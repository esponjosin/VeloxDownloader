use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use reqwest::Client;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncSeekExt, AsyncWriteExt};
use tokio::sync::RwLock;

use crate::download::chunk;
use crate::download::headers;
use crate::download::io_writer;
use crate::download::rate_limiter;
use crate::download::strategy::HostStrategy;
use crate::download::task::{ChunkInfo, DownloadStatus, DownloadTask};

/// Shared registry of active chunks for a download task.
/// Workers read chunk list; work-stealing monitor mutates it.
type ChunkRegistry = Arc<RwLock<Vec<ChunkInfo>>>;

/// Per-chunk progress detail sent to frontend for progress bar rendering.
#[derive(Clone, Serialize, Deserialize, Debug, Default)]
pub struct ChunkProgressDetail {
    pub index: usize,
    pub start: u64,
    pub end: u64,
    pub downloaded: u64,
    pub completed: bool,
}

/// Payload for download progress events
#[derive(Clone, Serialize, Deserialize, Debug, Default)]
pub struct DownloadProgressPayload {
    pub id: String,
    pub progress: u8,
    pub downloaded: u64,
    pub total: u64,
    pub speed: u64,
    pub remaining: u64,
    pub status: String,
    pub filename: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chunks: Option<Vec<ChunkProgressDetail>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub failed_chunks: Option<Vec<usize>>,
}

/// Internal state for a download
#[derive(Clone, Serialize, Deserialize, Debug, Default)]
pub struct DownloadState {
    total: u64,
    downloaded: u64,
    status: String,
    last_speed: u64,
    #[serde(default)]
    created_at: u64,
}

/// Configuration for the download engine
#[derive(Clone, Serialize, Deserialize, Debug, Default)]
pub struct EngineConfig {
    pub num_chunks: usize,
    pub chunk_size: u64,
    #[serde(skip)]
    pub app_handle: Option<AppHandle>,
}

/// The download engine
#[derive(Clone)]
pub struct Engine {
    downloads: Arc<Mutex<HashMap<String, DownloadState>>>,
    tasks: Arc<RwLock<HashMap<String, DownloadTask>>>,
    global_speed_limit: Arc<RwLock<u64>>,
    max_concurrent: Arc<RwLock<usize>>,
    app_handle: Option<AppHandle>,
    /// Global rate limiter shared across all active download chunks.
    /// `set_global_speed_limit()` updates its rate; chunk workers call `consume()`.
    pub speed_limiter: Arc<rate_limiter::RateLimiter>,
    /// Global proxy list (from user settings) merged into per-download strategies.
    pub global_proxies: Arc<RwLock<Vec<String>>>,
}

pub type DownloadEngine = Engine;

/// Extract short ID prefix for log disambiguation (first 8 chars of UUID).
fn short_id(id: &str) -> &str { &id[..id.len().min(8)] }

#[cfg(windows)]
fn mark_sparse(file: &std::fs::File) -> std::io::Result<()> {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::Ioctl::FSCTL_SET_SPARSE;
    use windows::Win32::System::IO::DeviceIoControl;

    let mut returned = 0u32;
    unsafe {
        DeviceIoControl(
            HANDLE(file.as_raw_handle()),
            FSCTL_SET_SPARSE,
            None,
            0,
            None,
            0,
            Some(&mut returned),
            None,
        )
    }
    .map_err(|e| std::io::Error::other(e.to_string()))
}

/// Single-chunk full-file download fallback when server doesn't support HTTP Range.
/// Returns total bytes downloaded or error with description (incl. link expiry).
#[allow(clippy::too_many_arguments)]
async fn fallback_full_download(
    url: String,
    file_path: String,
    total_downloaded: Arc<AtomicU64>,
    _app_handle: Option<AppHandle>,
    download_id: String,
    _filename: String,
    is_paused: Arc<AtomicBool>,
    speed_limit: Arc<AtomicU64>,
    cookies: String,
    host_strategy: HostStrategy,
    existing_bytes: u64,
) -> Result<u64, String> {
    let client = Client::builder()
        .connect_timeout(std::time::Duration::from_secs(host_strategy.connect_timeout_secs))
        .read_timeout(std::time::Duration::from_secs(host_strategy.read_timeout_secs))
        .build()
        .map_err(|e| e.to_string())?;

    let resume_offset = if existing_bytes > 0 {
        log::info!("[FALLBACK] Resuming from byte {} for {}", existing_bytes, download_id);
        existing_bytes
    } else {
        0
    };

    let headers = headers::build_full_download_headers(
        &url, &url, &cookies, resume_offset, &host_strategy,
    );
    let mut req = client.get(&url);
    for (k, v) in headers.iter() {
        req = req.header(k, v);
    }

    let response = req
        .send()
        .await
        .map_err(|e| format!("HTTP request failed: {}", e))?;

    let status = response.status().as_u16();

    // 416 Range Not Satisfiable — file already complete (resume past end)
    if status == 416 {
        log::info!("[FALLBACK] Server returned 416 — file already complete");
        return Ok(existing_bytes);
    }

    // Detect expired or inaccessible links
    if matches!(status, 403 | 404 | 410 | 451) {
        return Err(format!("Link expired or inaccessible (HTTP {})", status));
    }

    // 206 Partial Content — resume OK
    if status == 206 && resume_offset > 0 {
        log::info!("[FALLBACK] Server accepted resume from byte {}", resume_offset);
    } else if status != 200 && status != 206 {
        return Err(format!("Server returned HTTP {}", status));
    }

    // Reject HTML responses — server returned a web page instead of a file
    let content_type = response.headers().get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if content_type.contains("text/html") {
        return Err(format!(
            "Server returned HTML instead of file (HTTP {}). The link may require browser authentication or has expired.",
            status
        ));
    }

    let resuming = status == 206 && resume_offset > 0;
    let mut file = tokio::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(!resuming)
        .open(&file_path)
        .await
        .map_err(|e| format!("Failed to open file: {}", e))?;
    if resuming {
        file.seek(tokio::io::SeekFrom::Start(resume_offset))
            .await
            .map_err(|e| format!("Failed to seek file: {}", e))?;
    }

    let mut writer = tokio::io::BufWriter::with_capacity(1024 * 1024, file);
    let mut stream = response.bytes_stream();
    let mut downloaded: u64 = 0;
    let mut window_bytes: u64 = 0;
    let mut window_start = tokio::time::Instant::now();
    let window_duration = Duration::from_millis(250);

    while let Some(chunk) = stream.next().await {
        if is_paused.load(Ordering::Relaxed) {
            let _ = writer.flush().await;
            return Ok(downloaded);
        }

        let data = chunk.map_err(|e| format!("Stream error: {}", e))?;
        let len = data.len() as u64;

        writer
            .write_all(&data)
            .await
            .map_err(|e| format!("Write error: {}", e))?;

        downloaded += len;
        total_downloaded.fetch_add(len, Ordering::Relaxed);

        // Speed limiting
        let limit = speed_limit.load(Ordering::Relaxed);
        if limit > 0 {
            let window_limit = limit / 4;
            window_bytes += len;
            if window_limit > 0 && window_bytes >= window_limit {
                let elapsed = window_start.elapsed();
                if elapsed < window_duration {
                    tokio::time::sleep(window_duration - elapsed).await;
                }
                window_bytes = 0;
                window_start = tokio::time::Instant::now();
            }
        }
    }

    writer.flush().await.map_err(|e| format!("Flush error: {}", e))?;

    log::info!(
        "[FALLBACK] Full download complete: {} bytes for {}",
        downloaded,
        download_id
    );
    Ok(downloaded)
}

/// Remove a file, retrying briefly on Windows in case the I/O actor / worker
/// still holds the file handle for a few milliseconds while it shuts down.
async fn remove_file_with_retry(path: &std::path::Path) {
    for attempt in 0..25 {
        if !path.exists() {
            return;
        }
        match tokio::fs::remove_file(path).await {
            Ok(()) => return,
            Err(_) if attempt < 24 => {
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            Err(e) => {
                log::warn!("[REMOVE] Could not delete {}: {}", path.display(), e);
            }
        }
    }
}

impl Engine {
    pub async fn new(config: EngineConfig) -> Result<Self, String> {
        let engine = Engine {
            downloads: Arc::new(Mutex::new(HashMap::new())),
            tasks: Arc::new(RwLock::new(HashMap::new())),
            global_speed_limit: Arc::new(RwLock::new(0)),
            max_concurrent: Arc::new(RwLock::new(3)),
            app_handle: config.app_handle,
            speed_limiter: Arc::new(rate_limiter::RateLimiter::new(10 * 1024 * 1024, 0)),
            global_proxies: Arc::new(RwLock::new(Vec::new())),
        };

        // Background task to balance global speed limit across active downloads
        let engine_clone = engine.clone();
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(std::time::Duration::from_secs(1));
            loop {
                interval.tick().await;
                let global_limit = *engine_clone.global_speed_limit.read().await;

                let tasks = engine_clone.tasks.read().await;
                // Count active downloads
                let mut active_count = 0;
                for task in tasks.values() {
                    if task.status == DownloadStatus::Downloading {
                        active_count += 1;
                    }
                }

                if active_count > 0 {
                    let limit_per_task = if global_limit > 0 {
                        global_limit / active_count as u64
                    } else {
                        0
                    };

                    // Update limits
                    for task in tasks.values() {
                        if task.status == DownloadStatus::Downloading {
                            // If a task has a custom speed limit set, use that (min of custom/global)
                            // If no custom limit, use the calculated share
                            let target_limit = if task.speed_limit > 0 {
                                if limit_per_task > 0 {
                                    std::cmp::min(task.speed_limit, limit_per_task)
                                } else {
                                    task.speed_limit
                                }
                            } else {
                                limit_per_task
                            };
                            task.speed_limit_atomic
                                .store(target_limit, Ordering::Relaxed);
                        }
                    }
                }
            }
        });

        Ok(engine)
    }

    /// Returns IDs of downloads currently in Downloading status.
    pub async fn active_download_ids(&self) -> Vec<String> {
        let tasks = self.tasks.read().await;
        tasks.values()
            .filter(|t| t.status == DownloadStatus::Downloading)
            .map(|t| t.id.clone())
            .collect()
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn add_download_with_id(
        &self,
        id: String,
        url: String,
        filename: Option<String>,
        num_chunks: usize,
        referrer: String,
        cookies: String,
        save_dir: Option<String>,
    ) -> Result<DownloadTask, String> {
        let filename = filename.unwrap_or_else(|| "download".to_string());

        // Determine the base directory:
        // 1. User-specified save_dir (from dialog or config with variables expanded)
        // 2. OS default download directory
        let base_dir = save_dir
            .filter(|d| !d.is_empty())
            .unwrap_or_else(|| {
                dirs::download_dir()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|| ".".to_string())
            });

        // Ensure the directory exists
        if let Err(e) = std::fs::create_dir_all(&base_dir) {
            log::warn!("[ENGINE] Could not create download directory '{}': {}", base_dir, e);
        }

        let save_path = std::path::PathBuf::from(&base_dir)
            .join(&filename)
            .to_string_lossy()
            .to_string();

        // Filename collision avoidance: if file exists → file_1.ext, file_2.ext, etc.
        let (save_path, filename) = {
            let mut candidate = std::path::PathBuf::from(&save_path);
            let stem = candidate
                .file_stem()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string();
            let ext = candidate
                .extension()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string();
            let parent = candidate
                .parent()
                .unwrap_or_else(|| std::path::Path::new("."))
                .to_path_buf();

            let mut counter = 1u32;
            while candidate.exists() {
                let new_name = if ext.is_empty() {
                    format!("{}_{}", stem, counter)
                } else {
                    format!("{}_{}.{}", stem, counter, ext)
                };
                candidate = parent.join(&new_name);
                counter += 1;
                if counter > 9999 {
                    break;
                }
            }
            let new_filename = candidate
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string();
            (candidate.to_string_lossy().to_string(), new_filename)
        };

        let mut task = DownloadTask::new(id.clone(), url, filename, save_path, num_chunks, referrer);
        task.cookies = cookies;
        let task_clone = task.clone();

        let mut tasks = self.tasks.write().await;
        tasks.insert(id, task);

        Ok(task_clone)
    }

    pub async fn add_download(
        &self,
        url: String,
        filename: Option<String>,
        num_chunks: usize,
        referrer: String,
        cookies: String,
        save_dir: Option<String>,
    ) -> Result<DownloadTask, String> {
        let id = uuid::Uuid::new_v4().to_string();
        self.add_download_with_id(id, url, filename, num_chunks, referrer, cookies, save_dir)
            .await
    }

    pub async fn add_existing_task(&self, task: DownloadTask) {
        {
            let mut map = self.downloads.lock().unwrap();
            map.insert(
                task.id.clone(),
                DownloadState {
                    total: task.total_size,
                    downloaded: task.downloaded,
                    status: task.status.to_string(),
                    last_speed: 0,
                    created_at: std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .unwrap()
                        .as_millis() as u64,
                },
            );
        }
        let mut tasks = self.tasks.write().await;
        tasks.insert(task.id.clone(), task);
    }

    /// Start a download with dynamic work-stealing and I/O actor.
    pub async fn start_download(&self, id: String, total: u64) -> Result<(), String> {
        let (save_path, url, is_paused_flag, num_chunks, pre_existing_chunks, filename) = {
            let mut tasks = self.tasks.write().await;
            match tasks.get_mut(&id) {
                Some(task) => {
                    if task.total_size == 0 && total > 0 {
                        task.total_size = total;
                    }
                    task.status = DownloadStatus::Pending;
                    task.is_paused.store(false, Ordering::SeqCst);
                    (
                        task.save_path.clone(),
                        task.url.clone(),
                        task.is_paused.clone(),
                        task.num_chunks,
                        task.chunks.clone(),
                        task.filename.clone(),
                    )
                }
                None => return Err(format!("Task not found: {}", id)),
            }
        };

        let active_total = {
            let tasks = self.tasks.read().await;
            match tasks.get(&id) {
                Some(t) => t.total_size,
                None => total,
            }
        };

        let id_clone = id.clone();
        let engine = self.clone();
        let part_path = format!("{}.part", save_path);

        tokio::spawn(async move {
            // --- Queue System ---
            loop {
                {
                    let tasks = engine.tasks.read().await;
                    if let Some(task) = tasks.get(&id_clone) {
                        if task.status == DownloadStatus::Cancelled
                            || task.status == DownloadStatus::Paused
                        {
                            return;
                        }
                    } else {
                        return;
                    }
                }

                let active = {
                    let tasks = engine.tasks.read().await;
                    tasks
                        .values()
                        .filter(|t| matches!(t.status, DownloadStatus::Downloading))
                        .count()
                };
                let max = *engine.max_concurrent.read().await;
                if active < max {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(500)).await;
            }

            // --- We got a slot ---
            {
                let mut tasks = engine.tasks.write().await;
                if let Some(task) = tasks.get_mut(&id_clone) {
                    task.status = DownloadStatus::Downloading;
                } else {
                    return;
                }
            }

            // Pre-allocate .part file if needed
            if active_total > 0 {
                let mut needs_allocation = true;
                if let Ok(metadata) = tokio::fs::metadata(&part_path).await {
                    if metadata.len() == active_total {
                        needs_allocation = false;
                    }
                }
                if needs_allocation {
                    match tokio::fs::OpenOptions::new()
                        .create(true)
                        .write(true)
                        .truncate(false)
                        .open(&part_path)
                        .await
                    {
                        Ok(file) => {
                            let std_file = file.into_std().await;
                            #[cfg(windows)]
                            if let Err(e) = mark_sparse(&std_file) {
                                log::warn!("Could not mark file sparse: {}", e);
                            }
                            let _ = tokio::task::spawn_blocking(move || std_file.set_len(active_total)).await;
                        }
                        Err(e) => log::warn!("Could not open file for pre-allocation: {}", e),
                    }
                }
            }

            // --- Spawn I/O Actor ---
            let (disk_tx, io_error_rx, io_handle) = io_writer::spawn_io_actor(part_path.clone());

            // --- Create or rehydrate chunks with dynamic types ---
            let mut initial_downloaded = 0u64;
            let final_chunks: Vec<ChunkInfo> = if pre_existing_chunks.is_empty() {
                let mut c = Vec::new();
                if num_chunks > 0 && active_total > 0 {
                    let chunk_size = active_total / num_chunks as u64;
                    let last_chunk_extra = active_total % num_chunks as u64;
                    for i in 0..num_chunks {
                        let start = i as u64 * chunk_size;
                        let end = if i == num_chunks - 1 {
                            start + chunk_size + last_chunk_extra
                        } else {
                            start + chunk_size
                        };
                        c.push(ChunkInfo::new(i, start, end));
                    }
                }
                c
            } else {
                // Rebuild chunks with CURRENT num_chunks, mapping old progress to new layout.
                // Collect byte ranges from old chunks that have been downloaded.
                let mut completed_ranges: Vec<(u64, u64)> = Vec::new();
                for old in &pre_existing_chunks {
                    let old_dl = old.downloaded.load(Ordering::Relaxed);
                    if old_dl > 0 {
                        let dl_end = old.start + old_dl;
                        completed_ranges.push((old.start, dl_end));
                    }
                }

                // Sort and merge overlapping/adjacent ranges
                completed_ranges.sort_by_key(|r| r.0);
                let mut merged: Vec<(u64, u64)> = Vec::new();
                for (s, e) in completed_ranges {
                    if let Some(last) = merged.last_mut() {
                        if s <= last.1 {
                            last.1 = last.1.max(e);
                            continue;
                        }
                    }
                    merged.push((s, e));
                }

                // Create new chunks with current num_chunks
                let mut c = Vec::new();
                if num_chunks > 0 && active_total > 0 {
                    let chunk_size = active_total / num_chunks as u64;
                    let last_chunk_extra = active_total % num_chunks as u64;
                    for i in 0..num_chunks {
                        let new_start = i as u64 * chunk_size;
                        let new_end = if i == num_chunks - 1 {
                            new_start + chunk_size + last_chunk_extra
                        } else {
                            new_start + chunk_size
                        };

                        // Calculate overlap with merged completed ranges
                        let mut chunk_dl = 0u64;
                        for &(rs, re) in &merged {
                            if re <= new_start { continue; }
                            if rs >= new_end { break; }
                            let overlap_start = new_start.max(rs);
                            let overlap_end = new_end.min(re);
                            if overlap_end > overlap_start {
                                chunk_dl += overlap_end - overlap_start;
                            }
                        }

                        let dyn_chunk = ChunkInfo::new(i, new_start, new_end);
                        if chunk_dl > 0 {
                            dyn_chunk.downloaded.store(chunk_dl, Ordering::Relaxed);
                            initial_downloaded += chunk_dl;
                            // If entire chunk was already downloaded, mark completed
                            if chunk_dl >= new_end - new_start {
                                dyn_chunk.completed.store(true, Ordering::Relaxed);
                            }
                        }
                        c.push(dyn_chunk);
                    }
                }
                c
            };

            let chunk_registry: ChunkRegistry = Arc::new(RwLock::new(final_chunks));
            let total_downloaded = Arc::new(AtomicU64::new(initial_downloaded));
            let _total_downloaded_clone = total_downloaded.clone();
            let active_chunks = Arc::new(AtomicUsize::new(num_chunks));

            // Sync initial chunk state to task so save_checkpoint works mid-download
            {
                let mut tasks = engine.tasks.write().await;
                if let Some(task) = tasks.get_mut(&id_clone) {
                    let registry = chunk_registry.read().await;
                    task.chunks = registry.clone();
                    task.downloaded = initial_downloaded;
                }
            }

            // Initialize download state for progress monitor
            {
                let mut map = engine.downloads.lock().unwrap();
                map.insert(
                    id_clone.clone(),
                    DownloadState {
                        total: active_total,
                        downloaded: initial_downloaded,
                        status: "DOWNLOADING".to_string(),
                        last_speed: 0,
                        created_at: std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .unwrap()
                            .as_millis() as u64,
                    },
                );
            }

            // --- Progress Monitor ---
            let download_id_monitor = id_clone.clone();
            let app_handle = engine.app_handle.clone();
            // Clone for fallback use (progress monitor moves app_handle)
            let fallback_app_handle = engine.app_handle.clone();
            let downloads_map = engine.downloads.clone();
            let monitor_total_downloaded = total_downloaded.clone();
            let monitor_chunk_registry = chunk_registry.clone();
            let filename_monitor = filename.clone();
            let monitor_active_chunks = active_chunks.clone();

            tokio::spawn(async move {
                let mut last_bytes = monitor_total_downloaded.load(Ordering::Relaxed);
                let mut interval = tokio::time::interval(Duration::from_millis(250));
                // Exponential moving average (α=0.3) for smooth speed
                let mut ema_speed: f64 = 0.0;
                const EMA_ALPHA: f64 = 0.3;
                let mut has_initial_speed: bool = false;

                loop {
                    interval.tick().await;

                    let current_bytes = monitor_total_downloaded.load(Ordering::Relaxed);
                    let delta_bytes = current_bytes.saturating_sub(last_bytes);
                    let instant_speed = (delta_bytes as f64 / 0.25) as u64;

                    if !has_initial_speed {
                        ema_speed = instant_speed as f64;
                        has_initial_speed = true;
                    } else {
                        ema_speed = EMA_ALPHA * instant_speed as f64 + (1.0 - EMA_ALPHA) * ema_speed;
                    }
                    let smoothed_speed = ema_speed.max(0.0) as u64;

                    let remaining_bytes = active_total.saturating_sub(current_bytes);
                    let remaining = remaining_bytes.checked_div(smoothed_speed).unwrap_or(u64::MAX);

                    let progress = if active_total > 0 {
                        ((current_bytes as f64 / active_total as f64) * 100.0).min(100.0) as u8
                    } else {
                        0
                    };

                    let mut current_status = "DOWNLOADING".to_string();
                    let mut task_removed = false;
                    {
                        let mut map = downloads_map.lock().unwrap();
                        if let Some(state) = map.get_mut(&download_id_monitor) {
                            state.downloaded = current_bytes;
                            state.last_speed = smoothed_speed;
                            if current_bytes >= active_total && active_total > 0 {
                                state.status = "COMPLETED".to_string();
                            }
                            current_status = state.status.clone();
                        } else {
                            // Task was removed (user deleted) — stop monitoring
                            task_removed = true;
                        }
                    }

                    if task_removed { break; }

                    let (current_chunk_progress, failed_indices, _active_count): (Vec<ChunkProgressDetail>, Vec<usize>, usize) = {
                        let registry = monitor_chunk_registry.read().await;
                        let mut details = Vec::with_capacity(registry.len());
                        let mut failed = Vec::new();
                        let mut active = 0usize;
                        for c in registry.iter() {
                            let end_val = *c.end.lock().await;
                            let is_failed = c.failed.load(Ordering::Relaxed);
                            let is_completed = c.completed.load(Ordering::Relaxed);
                            if !is_failed && !is_completed { active += 1; }
                            if is_failed { failed.push(c.index); }
                            details.push(ChunkProgressDetail {
                                index: c.index,
                                start: c.start,
                                end: end_val,
                                downloaded: c.downloaded.load(Ordering::Relaxed),
                                completed: is_completed,
                            });
                        }
                        monitor_active_chunks.store(active.max(1), Ordering::Relaxed);
                        (details, failed, active)
                    };

                    if let Some(ref app) = app_handle {
                        let _ = app.emit(
                            "download-progress",
                            DownloadProgressPayload {
                                id: download_id_monitor.clone(),
                                progress,
                                downloaded: current_bytes,
                                total: active_total,
                                speed: smoothed_speed,
                                remaining,
                                status: current_status.clone(),
                                filename: filename_monitor.clone(),
                                chunks: Some(current_chunk_progress),
                                failed_chunks: if failed_indices.is_empty() { None } else { Some(failed_indices) },
                            },
                        );
                    }

                    if current_bytes >= active_total && active_total > 0 {
                        break;
                    }
                    if current_status != "DOWNLOADING" {
                        break;
                    }

                    last_bytes = current_bytes;
                }
            });

            // --- Chunk Workers ---
            // Build host strategy from the download URL (must precede clients)
            // Merge global proxy settings from user config.
            let host_strategy = {
                let tasks = engine.tasks.read().await;
                let url = tasks.get(&id_clone).map(|t| t.url.clone()).unwrap_or_default();
                let mut strategy = crate::download::strategy::StrategyRegistry::builtin().get_from_url(&url);
                let proxies = engine.global_proxies.read().await;
                if !proxies.is_empty() {
                    strategy = strategy.with_proxies(&proxies);
                }
                strategy
            };

            // Build per-proxy clients or single shared client
            let clients: Vec<Arc<Client>> = if !host_strategy.proxies.is_empty() {
                host_strategy.proxies.iter().map(|proxy| {
                    let mut builder = Client::builder()
                        .connect_timeout(std::time::Duration::from_secs(host_strategy.connect_timeout_secs))
                        .read_timeout(std::time::Duration::from_secs(host_strategy.read_timeout_secs))
                        .tcp_keepalive(std::time::Duration::from_secs(30))
                        .pool_max_idle_per_host(4);

                    if host_strategy.http1_only { builder = builder.http1_only(); }

                    // Configure proxy
                    if let Ok(proxy_url) = reqwest::Proxy::all(format!(
                        "{}://{}:{}", proxy.proxy_type, proxy.host, proxy.port
                    )) {
                        builder = builder.proxy(proxy_url);
                    }

                    Arc::new(builder.build().expect("Failed to create proxy HTTP client"))
                }).collect()
            } else {
                let mut builder = Client::builder()
                    .connect_timeout(std::time::Duration::from_secs(host_strategy.connect_timeout_secs))
                    .read_timeout(std::time::Duration::from_secs(host_strategy.read_timeout_secs))
                    .tcp_keepalive(std::time::Duration::from_secs(30))
                    .pool_max_idle_per_host(num_chunks + 4);

                if host_strategy.http1_only { builder = builder.http1_only(); }

                vec![Arc::new(builder.build().expect("Failed to create HTTP client"))]
            };

            let speed_limit_atomic = {
                let tasks = engine.tasks.read().await;
                if let Some(t) = tasks.get(&id_clone) {
                    t.speed_limit_atomic.clone()
                } else {
                    Arc::new(AtomicU64::new(0))
                }
            };

            // Capture cookies from the task for Cloudflare/auth bypass
            let task_cookies = {
                let tasks = engine.tasks.read().await;
                tasks.get(&id_clone).map(|t| t.cookies.clone()).unwrap_or_default()
            };


            // Single progress atomic per chunk for lightweight tracking
            let chunk_progress_vec: Vec<Arc<AtomicU64>> = {
                let registry = chunk_registry.read().await;
                registry.iter().map(|_| Arc::new(AtomicU64::new(0))).collect()
            };

            let error_slot = Arc::new(std::sync::Mutex::new(None));
            let error_slot_clone = error_slot.clone();

            // Launch initial chunk workers with staggered starts to avoid 429 thundering herd
            {
                let registry = chunk_registry.read().await;
                for (i, chunk_info) in registry.iter().enumerate() {
                    if chunk_info.completed.load(Ordering::Relaxed) || active_total == 0 {
                        continue;
                    }

                    // Stagger: delay 300ms between each chunk to avoid rate-limiting
                    if i > 0 {
                        tokio::time::sleep(std::time::Duration::from_millis(host_strategy.stagger_delay_ms)).await;
                    }

                    let chunk = chunk_info.clone();
                    let chunk_url = url.clone();
                    let chunk_client = clients[i % clients.len()].clone();
                    let chunk_total = total_downloaded.clone();
                    let chunk_paused = is_paused_flag.clone();
                    let chunk_speed = speed_limit_atomic.clone();
                    let chunk_tx = disk_tx.clone();
                    let idx = chunk.index;
                    let progress_atom = chunk_progress_vec[idx].clone();
                    let chunk_error_slot = error_slot.clone();
                    let chunk_cookies = task_cookies.clone();
                    let chunk_strategy = host_strategy.clone();
                    let chunk_active = active_chunks.clone();
                    let chunk_limiter = engine.speed_limiter.clone();

                    tokio::spawn(async move {
                        chunk::download_chunk_dynamic(
                            chunk,
                            chunk_url,
                            chunk_client,
                            chunk_tx,
                            chunk_total,
                            chunk_paused,
                            chunk_speed,
                            num_chunks,
                            chunk_active,
                            progress_atom,
                            chunk_error_slot,
                            chunk_cookies,
                            chunk_strategy,
                            chunk_limiter,
                        )
                        .await;
                    });
                }
            }

            // --- Work-Stealing Monitor ---
            let monitor_id = id_clone.clone();
            let monitor_registry = chunk_registry.clone();
            let monitor_url = url.clone();
            let monitor_clients = clients.clone();
            let monitor_total = total_downloaded.clone();
            let monitor_paused = is_paused_flag.clone();
            let monitor_speed = speed_limit_atomic.clone();
            let monitor_tx = disk_tx.clone();
            let monitor_engine = engine.clone();
            let monitor_active_total = active_total;
            let monitor_cookies = task_cookies.clone();
            let monitor_strategy = host_strategy.clone();
            let monitor_active = active_chunks.clone();

            let monitor_handle = tokio::spawn(async move {
                let mut last_progress: HashMap<usize, (Instant, u64)> = HashMap::new();

                loop {
                    tokio::time::sleep(Duration::from_millis(500)).await;

                    if monitor_paused.load(Ordering::Relaxed) {
                        continue;
                    }

                    // Check if we're still active
                    {
                        let tasks = monitor_engine.tasks.read().await;
                        match tasks.get(&monitor_id) {
                            Some(t) if t.status != DownloadStatus::Downloading => return,
                            None => return,
                            _ => {}
                        }
                    }

                    // Count active, completed, and failed chunks
                    let mut active_count = 0usize;
                    let mut completed_count = 0usize;
                    let mut failed_count = 0usize;
                    let mut target_idx: Option<usize> = None;
                    let mut max_remaining: u64 = 0;
                    let mut recovery_target: Option<usize> = None;
                    let mut max_failed_remaining: u64 = 0;

                    {
                        let registry = monitor_registry.read().await;
                        for (i, chunk) in registry.iter().enumerate() {
                            let completed = chunk.completed.load(Ordering::Relaxed);
                            let failed = chunk.failed.load(Ordering::Relaxed);
                            if !completed && !failed {
                                active_count += 1;
                                let remaining = chunk.remaining_bytes().await;
                                if remaining > max_remaining {
                                    max_remaining = remaining;
                                    target_idx = Some(i);
                                }
                            } else if completed && !failed {
                                completed_count += 1;
                            } else if failed {
                                failed_count += 1;
                                // Track failed chunks too for recovery mode
                                let remaining = chunk.remaining_bytes().await;
                                if remaining > max_failed_remaining {
                                    max_failed_remaining = remaining;
                                    recovery_target = Some(i);
                                }
                            }
                        }
                    }

                    // Stall detection: mark chunks making no progress past stall_timeout
                    {
                        let registry = monitor_registry.read().await;
                        let stall_to = Duration::from_secs(monitor_strategy.stall_timeout_secs);
                        for chunk in registry.iter() {
                            let completed = chunk.completed.load(Ordering::Relaxed);
                            let failed = chunk.failed.load(Ordering::Relaxed);
                            if !completed && !failed {
                                let cur = chunk.downloaded.load(Ordering::Relaxed);
                                let (last_update, last_dl) = last_progress.entry(chunk.index)
                                    .or_insert_with(|| (Instant::now(), cur));
                                if cur > *last_dl {
                                    *last_update = Instant::now();
                                    *last_dl = cur;
                                } else if last_update.elapsed() >= stall_to {
                                    log::warn!(
                                        "[{}][STALL] Chunk {} stalled {}s ({} bytes). Marking failed.",
                                        short_id(&monitor_id), chunk.index, stall_to.as_secs(), cur,
                                    );
                                    chunk.failed.store(true, Ordering::SeqCst);
                                    last_progress.remove(&chunk.index);
                                }
                            } else {
                                last_progress.remove(&chunk.index);
                            }
                        }
                    }

                    // Adaptive splitting logic:
                    // - Greedy steal: spare capacity available → split ANY remaining chunk
                    // - Recovery: all chunks failed → spawn 1 replacement after cooldown
                    let total_chunks = active_count + completed_count + failed_count;
                    let has_remaining = target_idx.is_some();
                    let has_spare_capacity = active_count < num_chunks && completed_count > 0;

                    let can_steal = has_spare_capacity
                        && has_remaining
                        && total_chunks < num_chunks * 3
                        && monitor_strategy.work_steal_enabled;

                    // Recovery mode: all chunks failed but work remains → spawn one replacement
                    let needs_recovery = active_count == 0
                        && failed_count > 0
                        && recovery_target.is_some()
                        && max_failed_remaining > 0
                        && total_chunks < num_chunks * 2;

                    if can_steal || needs_recovery {
                        let use_recovery = needs_recovery && !can_steal;
                        let tgt_idx = if use_recovery { recovery_target.unwrap() } else { target_idx.unwrap() };

                        if needs_recovery {
                            // Cooldown before respawning to let rate-limits reset
                            log::info!("[MONITOR] Recovery mode: {} failed chunks, sleeping 8s before respawn", failed_count);
                            tokio::time::sleep(Duration::from_secs(8)).await;
                        }

                        let should_split = if has_spare_capacity {
                            max_remaining > 0
                        } else {
                            max_remaining >= monitor_strategy.work_steal_threshold
                        };
                        if should_split || needs_recovery {
                                let thief = {
                                    let registry = monitor_registry.read().await;
                                    let target = &registry[tgt_idx];
                                    let target_end_guard = target.end.lock().await;
                                    let current_pos =
                                        target.start + target.downloaded.load(Ordering::SeqCst);
                                    // For recovery: use smaller split to avoid re-triggering rate limits
                                    let split_point = if needs_recovery {
                                        current_pos + (max_remaining / num_chunks as u64).min(50 * 1024 * 1024)
                                    } else {
                                        current_pos + (max_remaining / 2)
                                    };
                                    let original_end = *target_end_guard;
                                    drop(target_end_guard);

                                    // Reset failed flag for recovery
                                    if needs_recovery {
                                        target.failed.store(false, Ordering::SeqCst);
                                    }

                                    // Shrink original chunk
                                    {
                                        let mut end_guard = target.end.lock().await;
                                        *end_guard = split_point;
                                    }

                                    ChunkInfo::new(registry.len(), split_point, original_end)

                                };

                            // Add thief to registry
                            {
                                let mut registry = monitor_registry.write().await;
                                registry.push(thief.clone());
                            }

                            log::info!(
                                "WORK-STEALING: Split chunk {} at byte {}. Thief chunk {} covers {}-{}. Remaining: {} bytes",
                                tgt_idx,
                                thief.start,
                                thief.index,
                                thief.start,
                                *thief.end.lock().await,
                                max_remaining / 2,
                            );

                            // Spawn thief worker
                            let thief_url = monitor_url.clone();
                            let thief_client = monitor_clients[thief.index % monitor_clients.len()].clone();
                            let thief_tx = monitor_tx.clone();
                            let thief_total = monitor_total.clone();
                            let thief_paused = monitor_paused.clone();
                            let thief_speed = monitor_speed.clone();
                            let thief_error_slot = error_slot.clone();

                            let thief_cookies = monitor_cookies.clone();
                            let thief_strategy = monitor_strategy.clone();
                            let thief_active = monitor_active.clone();
                            let thief_limiter = monitor_engine.speed_limiter.clone();

                            tokio::spawn(async move {
                                let progress = Arc::new(AtomicU64::new(0));
                                chunk::download_chunk_dynamic(
                                    thief,
                                    thief_url,
                                    thief_client,
                                    thief_tx,
                                    thief_total,
                                    thief_paused,
                                    thief_speed,
                                    num_chunks,
                                    thief_active,
                                    progress,
                                    thief_error_slot,
                                    thief_cookies,
                                    thief_strategy,
                                    thief_limiter,
                                )
                                .await;
                            });
                        }
                    }
                }
            });

            // Wait for all chunks to finish, then recover failed ones
            let mut recovery_round = 0u32;
            const MAX_RECOVERY_ROUNDS: u32 = 3;
            loop {
                // Wait for current batch to settle
                loop {
                    tokio::time::sleep(Duration::from_millis(500)).await;

                    let (all_done, _any_failed) = {
                        let registry = chunk_registry.read().await;
                        let done = registry.iter().all(|c| {
                            c.completed.load(Ordering::Relaxed) || c.failed.load(Ordering::Relaxed)
                        });
                        let failed = registry.iter().any(|c| c.failed.load(Ordering::Relaxed));
                        (done, failed)
                    };

                    let is_cancelled = {
                        let tasks = engine.tasks.read().await;
                        matches!(
                            tasks.get(&id_clone).map(|t| t.status.clone()),
                            Some(DownloadStatus::Cancelled) | None
                        )
                    };

                    if is_cancelled {
                        log::info!("[{}] Download cancelled", short_id(&id_clone));
                        // Stop the work-stealing monitor right away so it releases its
                        // disk_tx clone and cannot spawn new workers after cancellation.
                        monitor_handle.abort();
                        if let Some(ref handle) = fallback_app_handle {
                            let _ = handle.emit("download-progress", DownloadProgressPayload {
                                id: id_clone.clone(), progress: 0,
                                downloaded: total_downloaded.load(Ordering::Relaxed),
                                total: active_total, speed: 0, remaining: 0,
                                status: "cancelled".to_string(), filename: filename.clone(),
                                chunks: None,
                                ..Default::default()
                            });
                        }
                        return;
                    }

                    if all_done { break; }
                }

                // Recovery: abort monitor, reset failed chunks in-place, re-spawn
                if recovery_round >= MAX_RECOVERY_ROUNDS { break; }

                // Check cancellation before recovery to prevent re-spawning after user delete
                let pre_recovery_cancelled = {
                    let tasks = engine.tasks.read().await;
                    matches!(
                        tasks.get(&id_clone).map(|t| t.status.clone()),
                        Some(DownloadStatus::Cancelled) | None
                    )
                };
                if pre_recovery_cancelled {
                    log::info!("[{}] Cancelled during stall wait — skipping recovery", short_id(&id_clone));
                    return;
                }

                // Abort work-stealing monitor so it doesn't interfere with recovery
                monitor_handle.abort();

                let candidates: Vec<(usize, u64, u64)> = {
                    let registry = chunk_registry.read().await;
                    let mut list = Vec::new();
                    for c in registry.iter() {
                        if c.failed.load(Ordering::Relaxed) && c.downloaded.load(Ordering::SeqCst) == 0 {
                            let end = *c.end.lock().await;
                            if end > c.start {
                                list.push((c.index, c.start, end));
                            }
                        }
                    }
                    list
                };

                if candidates.is_empty() { break; }

                recovery_round += 1;
                log::warn!("[RECOVERY] Round {}/{}: {} failed chunks, 10s cooldown...",
                    recovery_round, MAX_RECOVERY_ROUNDS, candidates.len());
                tokio::time::sleep(Duration::from_secs(10)).await;

                // Reset failed chunks in-place and re-spawn
                {
                    let registry = chunk_registry.read().await;
                    for (idx, start, end) in &candidates {
                        if let Some(c) = registry.iter().find(|x| x.index == *idx) {
                            c.failed.store(false, Ordering::SeqCst);
                            c.completed.store(false, Ordering::SeqCst);
                            c.downloaded.store(0, Ordering::SeqCst);
                            log::info!("[RECOVERY] Chunk {} reset ({:.1}MB)", idx, (end - start) as f64 / 1_048_576.0);

                            let chunk = c.clone();
                            let chunk_url = url.clone();
                            let chunk_client = clients[idx % clients.len()].clone();
                            let chunk_total = total_downloaded.clone();
                            let chunk_paused = is_paused_flag.clone();
                            let chunk_speed = speed_limit_atomic.clone();
                            let chunk_tx = disk_tx.clone();
                            let chunk_cookies = task_cookies.clone();
                            let chunk_strategy = host_strategy.clone();
                            let chunk_error_slot = error_slot_clone.clone();
                            let progress_atom = Arc::new(AtomicU64::new(0));
                            let chunk_active = active_chunks.clone();
                            let chunk_limiter = engine.speed_limiter.clone();

                            tokio::spawn(async move {
                                chunk::download_chunk_dynamic(
                                    chunk, chunk_url, chunk_client, chunk_tx, chunk_total,
                                    chunk_paused, chunk_speed, num_chunks, chunk_active,
                                    progress_atom, chunk_error_slot, chunk_cookies, chunk_strategy,
                                    chunk_limiter,
                                ).await;
                            });
                        }
                    }
                }
            }

            let _final_downloaded = total_downloaded.load(Ordering::Relaxed);
            let mut any_failed = {
                let registry = chunk_registry.read().await;
                registry.iter().any(|c| c.failed.load(Ordering::Relaxed))
            };

            // --- Range-not-supported fallback ---
            // Check BEFORE any_failed block: range_not_supported chunks are marked
            // completed (not failed), so any_failed may be false here.
            let all_range_not_supported = {
                let registry = chunk_registry.read().await;
                !registry.is_empty()
                    && registry.iter().all(|c| {
                        c.range_not_supported.load(Ordering::Relaxed)
                    })
            };

            if all_range_not_supported {
                log::info!(
                    "[FALLBACK] All chunks reported range-not-supported. Starting single-chunk fallback for {}",
                    id_clone
                );

                // Drop I/O actor sender (all chunk workers have exited).
                // The final drop + await happens after the status check below.

                let fallback_strategy = host_strategy.clone();
                let existing_bytes = total_downloaded.load(Ordering::Relaxed);

                match fallback_full_download(
                    url.clone(),
                    part_path.clone(),
                    total_downloaded.clone(),
                    fallback_app_handle,
                    id_clone.clone(),
                    filename.clone(),
                    is_paused_flag.clone(),
                    speed_limit_atomic.clone(),
                    task_cookies.clone(),
                    fallback_strategy,
                    existing_bytes,
                )
                .await
                {
                    Ok(dl) => {
                        log::info!("[FALLBACK] Completed: {} bytes", dl);
                        any_failed = false; // fallback succeeded
                    }
                    Err(e) => {
                        log::error!("[FALLBACK] Failed for {}: {}", id_clone, e);
                        any_failed = true; // fallback failed
                    }
                }
            }

            // Refresh final_downloaded after possible fallback
            let final_downloaded = total_downloaded.load(Ordering::Relaxed);

            // Abort work-stealing monitor (drops its disk_tx clone).
            // Then close I/O actor channel and wait for BufWriter flush.
            monitor_handle.abort();
            drop(disk_tx);
            let _ = io_handle.await;

            // Check I/O errors
            if !any_failed {
                if let Some(io_err) = io_error_rx.borrow().as_ref() {
                    log::error!("[ENGINE] I/O error during {}: {} at offset {}", id_clone, io_err.message, io_err.offset);
                    any_failed = true;
                    let mut slot = error_slot_clone.lock().unwrap();
                    *slot = Some(format!("Disk error ({}): {}", io_err.operation, io_err.message));
                }
            }

            // Update task state
            // Determine whether the download is fully done: no failures, all expected
            // bytes accounted for, AND the partial file physically exists with the
            // exact expected size. This prevents marking a download as completed
            // when a byte is missing, the file was truncated, or the rename would
            // silently fail (leaving a .part file behind with a COMPLETED status).
            let should_finalize = !any_failed && final_downloaded >= monitor_active_total && monitor_active_total > 0;
            let file_size_ok = if should_finalize {
                match tokio::fs::metadata(&part_path).await {
                    Ok(meta) => meta.len() == monitor_active_total,
                    Err(_) => false,
                }
            } else {
                false
            };

            {
                let mut tasks = engine.tasks.write().await;
                if let Some(task) = tasks.get_mut(&id_clone) {
                    task.downloaded = final_downloaded;
                    if should_finalize && file_size_ok {
                        task.status = DownloadStatus::Completed;
                    } else if any_failed {
                        let slot_guard = error_slot_clone.lock().unwrap();
                        let final_err = slot_guard.as_deref().unwrap_or("chunk download error");
                        task.status = DownloadStatus::Failed(final_err.to_string());
                    } else if should_finalize && !file_size_ok {
                        task.status = DownloadStatus::Failed(
                            "File incomplete: downloaded size does not match expected size".to_string(),
                        );
                    }
                    let registry = chunk_registry.read().await;
                    task.chunks = registry.clone();
                }
            }

            if should_finalize && file_size_ok {
                match tokio::fs::rename(&part_path, &save_path).await {
                    Ok(()) => {
                        // Keep checkpoint for completed downloads so they persist across restarts.
                        // Only cleanup happens via explicit user deletion (remove_task_and_file).
                        engine.save_checkpoint(&id_clone).await;

                        let mut map = engine.downloads.lock().unwrap();
                        if let Some(state) = map.get_mut(&id_clone) {
                            state.status = "COMPLETED".to_string();
                        }
                    }
                    Err(e) => {
                        log::error!(
                            "[ENGINE] Failed to rename {} to {}: {}",
                            std::path::Path::new(&part_path).display(),
                            std::path::Path::new(&save_path).display(),
                            e
                        );
                        if let Some(task) = engine.tasks.write().await.get_mut(&id_clone) {
                            task.status = DownloadStatus::Failed(format!(
                                "Failed to finalize file: {}",
                                e
                            ));
                        }
                        engine.save_checkpoint(&id_clone).await;
                    }
                }
            } else {
                engine.save_checkpoint(&id_clone).await;
            }
        });

        Ok(())
    }

    pub async fn save_checkpoint(&self, task_id: &str) {
        let task = {
            let tasks = self.tasks.read().await;
            tasks.get(task_id).cloned()
        };
        if let Some(t) = task {
            let cp_dir = crate::download::checkpoint::get_default_checkpoint_dir();
            let cp_manager = crate::download::checkpoint::CheckpointManager::new(cp_dir);
            let _ = cp_manager.save_checkpoint(&t).await;
        }
    }

    pub async fn pause_download(&self, id: String) -> Result<(), String> {
        {
            let mut tasks = self.tasks.write().await;
            if let Some(task) = tasks.get_mut(&id) {
                task.status = DownloadStatus::Paused;
                task.is_paused.store(true, Ordering::SeqCst);
            } else {
                return Err("Download not found".to_string());
            }
        }
        self.save_checkpoint(&id).await;
        {
            let mut map = self.downloads.lock().unwrap();
            if let Some(state) = map.get_mut(&id) {
                state.status = "PAUSED".to_string();
            }
        }
        Ok(())
    }

    pub async fn update_task_url(&self, id: &str, new_url: &str) -> Result<(), String> {
        let mut tasks = self.tasks.write().await;
        if let Some(task) = tasks.get_mut(id) {
            task.url = new_url.to_string();
            for chunk in &task.chunks {
                chunk.failed.store(false, Ordering::SeqCst);
                let dl = chunk.downloaded.load(Ordering::Relaxed);
                let end_val = *chunk.end.lock().await;
                if dl < (end_val - chunk.start) {
                    chunk.completed.store(false, Ordering::SeqCst);
                }
            }
            task.status = DownloadStatus::Paused;
            task.error_message = None;
        } else {
            return Err("Task not found".to_string());
        }
        drop(tasks);
        self.save_checkpoint(id).await;
        Ok(())
    }

    pub async fn set_task_num_chunks(&self, id: &str, num: usize) {
        let mut tasks = self.tasks.write().await;
        if let Some(task) = tasks.get_mut(id) {
            task.num_chunks = num;
        }
    }

    pub async fn resume_download(&self, id: String) -> Result<(), String> {
        let can_resume = {
            let tasks = self.tasks.read().await;
            if let Some(task) = tasks.get(&id) {
                task.can_resume()
            } else {
                return Err("Download not found".to_string());
            }
        };

        if can_resume {
            // Quick probe with cookies to check if URL is still alive
            let (url, referrer, cookies) = {
                let tasks = self.tasks.read().await;
                tasks.get(&id)
                    .map(|t| (t.url.clone(), t.referrer.clone(), t.cookies.clone()))
                    .unwrap_or_default()
            };

            if !url.is_empty() {
                match crate::download::probe::probe_url_with_cookies(&url, &referrer, &cookies).await {
                    Err(e) => {
                        // Warning only — never block resume. Chunk workers handle retries.
                        log::warn!("[RESUME] Probe warning for {}: {} (cookies={}bytes, continuing)",
                            id, e, cookies.len());
                    }
                    Ok(probe) => {
                        log::info!("[RESUME] Probe OK: {} accepts_ranges={}, size={}MB",
                            id, probe.accepts_ranges, probe.size as f64 / 1_048_576.0);
                    }
                }
            }

            let size = {
                let tasks = self.tasks.read().await;
                tasks.get(&id).map(|t| t.total_size).unwrap_or(0)
            };
            self.start_download(id, size).await
        } else {
            Err("Cannot resume this download".to_string())
        }
    }

    pub async fn cancel_download(&self, id: String) -> Result<(), String> {
        {
            let mut tasks = self.tasks.write().await;
            if let Some(task) = tasks.get_mut(&id) {
                task.status = DownloadStatus::Cancelled;
                // Signal all chunk workers / fallback / retry loops to stop immediately.
                task.is_paused.store(true, Ordering::SeqCst);
            } else {
                return Err("Download not found".to_string());
            }
        }
        // Also update downloads map immediately so progress monitor stops
        let mut map = self.downloads.lock().unwrap();
        if let Some(state) = map.get_mut(&id) {
            state.status = "CANCELLED".to_string();
        }
        Ok(())
    }

    /// Fully remove a task from the engine. If delete_file is true, also delete
    /// the downloaded file and its .part from disk, plus the checkpoint.
    pub async fn remove_task_and_file(&self, id: &str, delete_file: bool) -> Result<(), String> {
        // Cancel active download first so workers stop downloading/writing to disk.
        // This sets the shared is_paused flag used by every chunk worker and retry loop.
        let cancel_result = self.cancel_download(id.to_string()).await;

        let task = {
            let mut tasks = self.tasks.write().await;
            tasks.remove(id)
        };
        match task {
            Some(task) => {
                let _ = cancel_result;
                if delete_file {
                    let path = std::path::PathBuf::from(&task.save_path);
                    let part_path = std::path::PathBuf::from(format!("{}.part", task.save_path));
                    remove_file_with_retry(&path).await;
                    remove_file_with_retry(&part_path).await;
                }
                let cp_dir = crate::download::checkpoint::get_default_checkpoint_dir();
                let cp_manager = crate::download::checkpoint::CheckpointManager::new(cp_dir);
                let _ = cp_manager.cleanup_checkpoint(id).await;
                {
                    let mut map = self.downloads.lock().unwrap();
                    map.remove(id);
                }
                Ok(())
            }
            None => Err("Download not found".to_string()),
        }
    }

    pub async fn set_download_speed(&self, id: String, speed_limit: u64) -> Result<(), String> {
        let mut tasks = self.tasks.write().await;
        if let Some(task) = tasks.get_mut(&id) {
            task.speed_limit = speed_limit;
            Ok(())
        } else {
            Err("Download not found".to_string())
        }
    }

    pub async fn set_global_proxies(&self, proxies: Vec<String>) {
        let mut current = self.global_proxies.write().await;
        *current = proxies;
    }

    pub async fn set_global_speed_limit(&self, limit: u64) -> Result<(), String> {
        let mut global_limit = self.global_speed_limit.write().await;
        *global_limit = limit;
        self.speed_limiter.set_rate(limit).await;
        Ok(())
    }

    pub async fn set_max_concurrent(&self, max: usize) -> Result<(), String> {
        let mut max_concurrent = self.max_concurrent.write().await;
        *max_concurrent = max;
        Ok(())
    }

    pub async fn get_tasks(&self) -> Vec<DownloadTask> {
        let tasks = self.tasks.read().await;
        tasks.values().cloned().collect()
    }

    pub async fn get_task(&self, id: &str) -> Option<DownloadTask> {
        let tasks = self.tasks.read().await;
        tasks.get(id).cloned()
    }

    pub fn taskbar_snapshot(&self) -> (u64, u64, bool, bool) {
        let map = self.downloads.lock().unwrap();
        let mut downloaded = 0u64;
        let mut total = 0u64;
        let mut active = false;
        let mut error = false;
        for state in map.values() {
            match state.status.as_str() {
                "DOWNLOADING" => {
                    active = true;
                    downloaded += state.downloaded;
                    total += state.total;
                }
                "FAILED" => error = true,
                _ => {}
            }
        }
        (downloaded, total, active, error)
    }

    pub async fn get_engine_downloads(&self) -> Vec<DownloadProgressPayload> {
        let rows: Vec<(String, u8, u64, u64, u64, u64, String)> = {
            let map = self.downloads.lock().unwrap();
            map.iter()
                .map(|(id, state)| {
                    let progress = if state.total > 0 {
                        ((state.downloaded as f64 / state.total as f64) * 100.0) as u8
                    } else {
                        0
                    };
                    let remaining = state
                        .total
                        .saturating_sub(state.downloaded)
                        .checked_div(state.last_speed)
                        .unwrap_or(0);
                    (
                        id.clone(),
                        progress,
                        state.downloaded,
                        state.total,
                        state.last_speed,
                        remaining,
                        state.status.clone(),
                    )
                })
                .collect()
        };
        let tasks = self.tasks.read().await;
        rows.into_iter()
            .map(|(id, progress, downloaded, total, speed, remaining, status)| {
                let filename = tasks
                    .get(&id)
                    .map(|t| t.filename.clone())
                    .unwrap_or_else(|| "Unknown".to_string());
                DownloadProgressPayload {
                    id,
                    progress,
                    downloaded,
                    total,
                    speed,
                    remaining,
                    status,
                    filename,
                    chunks: None,
                    ..Default::default()
                }
            })
            .collect()
    }
}
