#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod download;
mod native_host;
mod updater;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use dirs;
use download::engine::{DownloadEngine, EngineConfig};
use download::task::DownloadTask;
use serde::{Deserialize, Serialize};
use std::io::BufReader;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::sync::Mutex;
use std::thread;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri::window::{ProgressBarState, ProgressBarStatus};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::RwLock;
use tokio::time::{interval, Duration as TokioDuration};
use std::io::BufRead;

// Download state (legacy compatibility)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Download {
    pub id: String,
    pub url: String,
    pub filename: String,
    pub size: u64,
    pub downloaded: u64,
    pub progress: f32,
    pub status: String,
    pub remaining: Option<u64>,
    pub speed: Option<u64>,
    pub added: String,
    #[serde(rename = "type")]
    pub file_type: String,
    pub path: String,
    #[serde(default)]
    pub referrer: String,
}

// Convert DownloadTask to Download for frontend compatibility
impl From<&DownloadTask> for Download {
    fn from(task: &DownloadTask) -> Self {
        Self {
            id: task.id.clone(),
            url: task.url.clone(),
            filename: task.filename.clone(),
            size: task.total_size,
            downloaded: task.downloaded,
            progress: task.progress,
            status: task.status.to_string(),
            remaining: None,
            speed: Some(task.speed),
            added: task.added_at.clone(),
            file_type: task.file_type.clone(),
            path: task.save_path.clone(),
            referrer: task.referrer.clone(),
        }
    }
}

impl From<DownloadTask> for Download {
    fn from(task: DownloadTask) -> Self {
        let mut d = Self::from(&task);
        d.referrer = task.referrer.clone();
        d
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Queue {
    pub id: String,
    pub name: String,
    pub file_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    selected_preset: String,
    speed_presets: std::collections::HashMap<String, u64>,
    default_download_folder: String,
    default_connections: usize,
    #[serde(default)]
    queues: Vec<Queue>,
    #[serde(default)]
    blocked_domains: Vec<String>,
    #[serde(default)]
    proxies: Vec<String>,
    #[serde(default)]
    apply_updates_on_close: bool,
    #[serde(default = "default_language")]
    language: String,
}

impl Default for AppConfig {
    fn default() -> Self {
        let default_folder = dirs::download_dir()
            .unwrap_or_else(|| std::path::PathBuf::from("."))
            .to_string_lossy()
            .into_owned();

        Self {
            selected_preset: "unlimited".to_string(),
            speed_presets: {
                let mut map = std::collections::HashMap::new();
                map.insert("slow".to_string(), 1u64);
                map.insert("medium".to_string(), 2u64);
                map.insert("fast".to_string(), 5u64);
                map.insert("unlimited".to_string(), 0u64);
                map
            },
            default_download_folder: default_folder,
            default_connections: 8,
            queues: Vec::new(),
            blocked_domains: Vec::new(),
            proxies: Vec::new(),
            apply_updates_on_close: false,
            language: default_language(),
        }
    }
}

fn default_language() -> String {
    "en".to_string()
}

pub struct AppState {
    pub shutdown_flag: AtomicBool,
    pub app_handle: Mutex<Option<AppHandle>>,
    pub download_engine: tokio::sync::Mutex<Option<Arc<RwLock<Option<DownloadEngine>>>>>,
    pub config: Mutex<AppConfig>,
    pub active_tunnels: Mutex<std::collections::HashMap<u64, TcpStream>>,
    pub launched_by_browser: AtomicBool,
    /// Direct native-messaging stdio channel is alive (app launched by the browser).
    pub direct_native_active: AtomicBool,
    /// Downloads received from the browser extension that the frontend has not
    /// consumed yet (e.g. app cold-started from the browser before webview mounted).
    pub pending_downloads: Mutex<Vec<PendingDownload>>,
    /// Pending downloads not settled yet (neither confirmed nor rejected), keyed by extension id.
    /// Value: (download, originating Tunnel id; None for direct stdio).
    pub active_pending: Mutex<std::collections::HashMap<String, (PendingDownload, Option<u64>)>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PendingDownload {
    pub id: String,
    pub url: String,
    pub filename: Option<String>,
    pub size: u64,
    pub referrer: String,
    pub cookies: String,
}

fn load_config() -> AppConfig {
    if let Some(config_dir) = dirs::config_dir() {
        let path = config_dir.join("velox-downloader").join("config.json");
        if path.exists() {
            if let Ok(content) = std::fs::read_to_string(&path) {
                if let Ok(config) = serde_json::from_str::<AppConfig>(&content) {
                    return config;
                }
            }
        }
    }
    AppConfig::default()
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            shutdown_flag: AtomicBool::new(false),
            app_handle: Mutex::new(None),
            download_engine: tokio::sync::Mutex::new(None),
            config: Mutex::new(load_config()),
            active_tunnels: Mutex::new(std::collections::HashMap::new()),
            launched_by_browser: AtomicBool::new(false),
            direct_native_active: AtomicBool::new(false),
            pending_downloads: Mutex::new(Vec::new()),
            active_pending: Mutex::new(std::collections::HashMap::new()),
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
pub struct TunnelMessage {
    #[serde(rename = "type")]
    pub msg_type: String,
    pub payload: serde_json::Value,
    #[serde(default, rename = "requestId")]
    pub request_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct TunnelResponse {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "requestId")]
    pub request_id: Option<String>,
}

// ========== BROADCAST TO PROXIES/EXTENSION ==========

fn broadcast_to_extension(state: &AppState, response: &TunnelResponse) {
    // Direct stdio native messaging (app launched by the browser) also receives
    // spontaneous notifications framed as TunnelResponse messages.
    if state.direct_native_active.load(Ordering::SeqCst) {
        let _ = write_native_message(response);
    }

    let mut tunnels = state.active_tunnels.lock().unwrap();
    if let Ok(json_str) = serde_json::to_string(response) {
        let json_line = format!("{}\n", json_str);
        tunnels.retain(|_, stream| {
            if stream.write_all(json_line.as_bytes()).is_err() {
                false // Connection failed, remove it
            } else {
                let _ = stream.flush();
                true // Keep connection
            }
        });
    }
}

/// Explicit graceful shutdown notification so the extension can resume unresolved
/// downloads immediately instead of waiting for the native messaging pipe to close.
pub(crate) fn notify_app_closing(state: &AppState, reason: &str) {
    broadcast_to_extension(
        state,
        &TunnelResponse {
            success: true,
            data: Some(serde_json::json!({
                "type": "app_closing",
                "reason": reason,
            })),
            error: None,
            request_id: None,
        },
    );
}

/// Remove active pending downloads matching id (or legacy url fallback) from both
/// the active map and the unread queue. Returns the removed pending ids.
fn remove_pending_ids(state: &AppState, pending_id: Option<&str>, url: &str) -> Vec<String> {
    let mut removed_ids: Vec<String> = Vec::new();
    {
        let mut active = state.active_pending.lock().unwrap();
        if let Some(id) = pending_id {
            if active.remove(id).is_some() {
                removed_ids.push(id.to_string());
            }
        } else if let Some(key) = active
            .iter()
            .find(|(_, (pending, _))| pending.url == url)
            .map(|(key, _)| key.clone())
        {
            active.remove(&key);
            removed_ids.push(key);
        }
    }
    if !removed_ids.is_empty() {
        let mut queue = state.pending_downloads.lock().unwrap();
        queue.retain(|pending| !removed_ids.contains(&pending.id));
    }
    removed_ids
}

fn notify_downloads_accepted(state: &AppState, ids: Vec<String>) {
    if ids.is_empty() {
        return;
    }
    broadcast_to_extension(
        state,
        &TunnelResponse {
            success: true,
            data: Some(serde_json::json!({
                "type": "download_accepted",
                "ids": ids,
            })),
            error: None,
            request_id: None,
        },
    );
}

/// Native messaging channel (direct stdio or a TCP proxy tunnel) closed.
/// The extension resumes its pending downloads in the browser, so drop them here
/// and tell the frontend to close/remove the corresponding confirmation UI.
fn handle_native_channel_closed(state: &AppState, tunnel_id: Option<u64>) {
    let cancelled_ids: Vec<String> = {
        let mut active = state.active_pending.lock().unwrap();
        let matching: Vec<String> = active
            .iter()
            .filter(|(_, (_, owner))| match tunnel_id {
                Some(id) => *owner == Some(id),
                None => owner.is_none(),
            })
            .map(|(id, _)| id.clone())
            .collect();
        for id in &matching {
            active.remove(id);
        }
        matching
    };
    if cancelled_ids.is_empty() {
        return;
    }
    {
        let mut queue = state.pending_downloads.lock().unwrap();
        queue.retain(|pending| !cancelled_ids.contains(&pending.id));
    }
    if let Some(handle) = state.app_handle.lock().unwrap().clone() {
        let _ = handle.emit("pending-downloads-cancelled", cancelled_ids);
    }
}

// ========== PATH VARIABLE EXPANSION ==========

/// Extract the domain from a URL (e.g., "https://example.com/path/file.zip" → "example.com")
fn extract_domain_from_url(url: &str) -> String {
    url.split("://")
        .nth(1)
        .unwrap_or(url)
        .split('/')
        .next()
        .unwrap_or("unknown")
        .split(':')
        .next()
        .unwrap_or("unknown")
        .to_string()
}

/// Simplify a MIME content type into a friendly folder name
fn simplify_content_type(content_type: &str) -> String {
    let ct = content_type.to_lowercase();
    if ct.contains("video") || ct.contains("mp4") || ct.contains("mkv") || ct.contains("webm") {
        "video".to_string()
    } else if ct.contains("image") || ct.contains("png") || ct.contains("jpg") || ct.contains("jpeg") || ct.contains("gif") || ct.contains("webp") || ct.contains("svg") {
        "image".to_string()
    } else if ct.contains("audio") || ct.contains("mp3") || ct.contains("wav") || ct.contains("flac") || ct.contains("ogg") {
        "audio".to_string()
    } else if ct.contains("pdf") || ct.contains("document") || ct.contains("text") || ct.contains("doc") || ct.contains("xls") || ct.contains("ppt") {
        "document".to_string()
    } else if ct.contains("zip") || ct.contains("rar") || ct.contains("7z") || ct.contains("tar") || ct.contains("gz") || ct.contains("compress") {
        "archive".to_string()
    } else if ct.contains("application") || ct.contains("octet-stream") || ct.contains("binary") {
        "application".to_string()
    } else {
        "other".to_string()
    }
}

/// Expand path variables in a directory template.
/// Supported variables:
///   %date%         → YYYY-MM-DD (current date)
///   %year%         → YYYY
///   %month%        → MM
///   %day%          → DD
///   %content_type% → simplified MIME category (video, image, audio, document, archive, other)
///   %domain%       → domain extracted from download URL
fn expand_path_variables(template: &str, content_type: &str, domain: &str) -> String {
    let now = chrono::Local::now();
    let result = template
        .replace("%date%", &now.format("%Y-%m-%d").to_string())
        .replace("%year%", &now.format("%Y").to_string())
        .replace("%month%", &now.format("%m").to_string())
        .replace("%day%", &now.format("%d").to_string())
        .replace("%content_type%", content_type)
        .replace("%domain%", domain);
    result
}

// ========== PIPELINE CENTRALIZADA ==========

async fn pipeline_add_download(
    state: &AppState,
    url: String,
    mut filename: Option<String>,
    mut size: u64,
    source: &str,
    referrer: String,
    cookies: String,
    save_path: Option<String>,
) -> Result<Download, String> {
    let id = uuid::Uuid::new_v4().to_string();
    let default_chunks = {
        let config = state.config.lock().unwrap();
        config.default_connections
    };

    // 0. Resolve URL for known file-hosting services (gofile.io, etc.)
    let resolved = {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(15))
            .build()
            .unwrap_or_default();
        download::resolver::resolve_url(&url, &client).await
    };
    let effective_url = resolved.as_ref().map(|r| r.direct_url.clone()).unwrap_or(url.clone());
    if resolved.is_some() {
        log::info!("[PIPELINE] Resolved URL: {} -> {}", url, effective_url);
        if filename.is_none() {
            filename = resolved.as_ref().and_then(|r| r.filename.clone());
        }
        if size == 0 {
            size = resolved.as_ref().and_then(|r| r.size).unwrap_or(0);
        }
    }

    // 1. Probe the URL to determine strategy, validate content, and get metadata
    let probe_result = download::probe::probe_url_with_cookies(&effective_url, &referrer, &cookies).await.ok();
    if let Some(ref probe) = probe_result {
        let probe_filename = probe.filename.clone();

        // If the probe extracted a filename from the Content-Disposition header,
        // prefer it when the current name looks URL-derived (no extension, e.g. a
        // GitHub release-asset UUID path). Content-Disposition is the server's
        // authoritative filename.
        if probe.content_disposition.is_some() && probe_filename.is_some() {
            let current_has_ext = filename.as_ref().map(|f| f.contains('.')).unwrap_or(false);
            if !current_has_ext {
                filename = probe_filename;
            } else if filename.is_none() {
                filename = probe_filename;
            }
        } else if filename.is_none() {
            filename = probe_filename;
        }

        if size == 0 {
            size = probe.size;
        }
    }

    // Fallback filename from URL if probe didn't provide one
    if filename.is_none() || filename.as_deref() == Some("") {
        filename = Some(effective_url
            .split('/').last().unwrap_or("download")
            .split('?').next().unwrap_or("download")
            .to_string());
        if filename.as_deref() == Some("") {
            filename = Some("download".to_string());
        }
    }

    // 2. Determine effective chunk count: 1 if server doesn't support Range
    let effective_chunks = probe_result.as_ref()
        .map(|p| if p.accepts_ranges { default_chunks } else { 1 })
        .unwrap_or(default_chunks);

    // 3. Fallback por si acaso falla la red
    let resolved_filename = filename.unwrap_or_else(|| {
        let fallback = url.split('/')
            .last()
            .unwrap_or("download")
            .split('?')
            .next()
            .unwrap_or("download")
            .to_string();
        if fallback.is_empty() { "download".to_string() } else { fallback }
    });

    // 3. Obtención del motor
    let engine_lock = state.download_engine.lock().await;
    let engine_arc = engine_lock
        .as_ref()
        .ok_or("Download engine not initialized yet")?;
    let engine_read = engine_arc.read().await;
    let engine = engine_read
        .as_ref()
        .ok_or("Download engine not available")?;

    // 3. Expand save path variables and resolve the final save directory
    let expanded_save_dir = {
        let config = state.config.lock().unwrap();
        let path_template = save_path
            .filter(|p| !p.is_empty())
            .unwrap_or_else(|| config.default_download_folder.clone());

        if path_template.is_empty() {
            None
        } else {
            let content_type = probe_result
                .as_ref()
                .map(|p| simplify_content_type(&p.content_type))
                .unwrap_or_else(|| "other".to_string());
            let domain = extract_domain_from_url(&effective_url);
            Some(expand_path_variables(&path_template, &content_type, &domain))
        }
    };

    // 4. Agregar al motor de descargas (usando la URL resuelta)
    let task = engine
        .add_download_with_id(
            id.clone(),
            effective_url.clone(),
            Some(resolved_filename.clone()),
            effective_chunks,
            referrer.clone(),
            cookies,
            expanded_save_dir,
        )
        .await
        .map_err(|e| format!("Failed to add download: {}", e))?;

    let download = Download::from(&task);

    // 5. Sync global proxies from config to engine before starting
    let proxies = state.config.lock().unwrap().proxies.clone();
    if !proxies.is_empty() {
        engine.set_global_proxies(proxies).await;
    }

    // 6. Intentar resolver el tamaño exacto si sigue en 0
    let resolved_size = if size == 0 {
        let resolved = resolve_file_size(&effective_url, &referrer).await;
        if resolved == 0 {
            log::warn!("[PIPELINE] Could not resolve size for {}, starting with unknown size", id);
        }
        resolved
    } else {
        size
    };

    // 7. ¡INICIAR LA DESCARGA!
    if let Err(e) = engine.start_download(id.clone(), resolved_size).await {
        log::warn!("[PIPELINE] Could not auto-start {}: {}", id, e);
    }

    // 8. Emitir al frontend de la aplicación
    if let Some(app_handle) = state.app_handle.lock().unwrap().clone() {
        let _ = app_handle.emit("new-download", &download);
    }

    log::info!(
        "[PIPELINE] Download created: id={}, source={}, file={}",
        id,
        source,
        resolved_filename
    );

    Ok(download)
}

// ========== TAURI COMMANDS ==========

#[tauri::command]
async fn add_download(
    url: String,
    filename: String,
    size: u64,
    path: Option<String>,
    state: State<'_, Arc<AppState>>,
) -> Result<Download, String> {
    pipeline_add_download(&state, url, Some(filename), size, "ui", String::new(), String::new(), path).await
}

/// Confirm and start a download from the extension (user chose path+filename in dialog)
#[tauri::command]
async fn confirm_download(
    url: String,
    filename: String,
    path: Option<String>,
    size: u64,
    referrer: String,
    cookies: String,
    pending_id: Option<String>,
    state: State<'_, Arc<AppState>>,
) -> Result<Download, String> {
    if let Some(ref id) = pending_id {
        if !state.active_pending.lock().unwrap().contains_key(id) {
            return Err("Pending download was cancelled".to_string());
        }
    }
    let result = pipeline_add_download(
        &state,
        url.clone(),
        Some(filename),
        size,
        "ui-confirm",
        referrer,
        cookies,
        path,
    )
    .await;
    if result.is_ok() {
        let removed = remove_pending_ids(&state, pending_id.as_deref(), &url);
        let accepted_ids = match pending_id {
            Some(id) => vec![id],
            None => removed,
        };
        notify_downloads_accepted(&state, accepted_ids);
    }
    result
}

#[tauri::command]
async fn get_downloads(state: State<'_, Arc<AppState>>) -> Result<Vec<Download>, String> {
    get_engine_downloads(state).await
}

#[tauri::command]
async fn pause_download(id: String, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    engine_pause_download(id, state).await
}

#[tauri::command]
async fn resume_download(id: String, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    engine_resume_download(id, state).await
}

#[tauri::command]
async fn start_download(
    url: String,
    filename: Option<String>,
    size: u64,
    path: Option<String>,
    state: State<'_, Arc<AppState>>,
) -> Result<Download, String> {
    pipeline_add_download(&state, url, filename, size, "ui-start", String::new(), String::new(), path).await
}

#[tauri::command]
async fn engine_pause_download(id: String, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let engine_opt = state.download_engine.lock().await;
    let engine_opt = engine_opt.as_ref().ok_or("Download engine not initialized")?;
    let engine_guard = engine_opt.read().await;
    let engine = engine_guard.as_ref().ok_or("Download engine not available")?;
    engine.pause_download(id).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn engine_resume_download(id: String, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let engine_opt = state.download_engine.lock().await;
    let engine_opt = engine_opt.as_ref().ok_or("Download engine not initialized")?;
    let engine_guard = engine_opt.read().await;
    let engine = engine_guard.as_ref().ok_or("Download engine not available")?;

    // Sync num_chunks with current config before resuming
    let default_chunks = {
        let config = state.config.lock().unwrap();
        config.default_connections
    };
    engine.set_task_num_chunks(&id, default_chunks).await;

    engine.resume_download(id).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_file_icon(ext: String) -> Result<String, String> {
    let ext_clean = if ext.starts_with('.') { ext } else { format!(".{}", ext) };
    match systemicons::get_icon(&ext_clean, 32) {
        Ok(bytes) => Ok(format!("data:image/png;base64,{}", STANDARD.encode(&bytes))),
        Err(_) => Err("Icon not found".to_string()),
    }
}

#[tauri::command]
async fn engine_cancel_download(id: String, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let engine_guard = state.download_engine.lock().await;
    if let Some(engine_opt) = engine_guard.as_ref() {
        let engine = engine_opt.read().await;
        if let Some(eng) = engine.as_ref() {
            eng.cancel_download(id).await.map_err(|e| e.to_string())
        } else {
            Err("Engine not initialized".to_string())
        }
    } else {
        Err("Engine wrapper missing".to_string())
    }
}

#[tauri::command]
async fn remove_download(id: String, delete_file: bool, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let engine_opt = state.download_engine.lock().await;
    let engine_opt = engine_opt.as_ref().ok_or("Download engine not initialized")?;
    let engine_guard = engine_opt.read().await;
    let engine = engine_guard.as_ref().ok_or("Download engine not available")?;
    engine.remove_task_and_file(&id, delete_file).await
}

#[tauri::command]
async fn check_files_exist(paths: Vec<String>) -> Result<Vec<bool>, String> {
    Ok(paths.iter().map(|p| std::path::Path::new(p).exists()).collect())
}

#[tauri::command]
async fn set_max_concurrent(max: usize, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let engine_guard = state.download_engine.lock().await;
    if let Some(engine_opt) = engine_guard.as_ref() {
        let engine = engine_opt.read().await;
        if let Some(eng) = engine.as_ref() {
            eng.set_max_concurrent(max).await.map_err(|e| e.to_string())
        } else {
            Err("Engine not initialized".to_string())
        }
    } else {
        Err("Engine wrapper missing".to_string())
    }
}

#[tauri::command]
async fn set_download_speed(id: String, speed_limit: u64, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let engine_opt = state.download_engine.lock().await;
    let engine_opt = engine_opt.as_ref().ok_or("Download engine not initialized")?;
    let engine_guard = engine_opt.read().await;
    let engine = engine_guard.as_ref().ok_or("Download engine not available")?;
    engine.set_download_speed(id, speed_limit).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_global_speed_limit(limit: u64, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let engine_opt = state.download_engine.lock().await;
    let engine_opt = engine_opt.as_ref().ok_or("Download engine not initialized")?;
    let engine_guard = engine_opt.read().await;
    let engine = engine_guard.as_ref().ok_or("Download engine not available")?;
    engine.set_global_speed_limit(limit).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_engine_downloads(state: State<'_, Arc<AppState>>) -> Result<Vec<Download>, String> {
    let engine_opt = state.download_engine.lock().await;
    match engine_opt.as_ref() {
        Some(engine_guard) => {
            let guard = engine_guard.read().await;
            match guard.as_ref() {
                Some(engine) => {
                    let tasks = engine.get_tasks().await;
                    Ok(tasks.iter().map(Download::from).collect())
                }
                None => Ok(Vec::new()),
            }
        }
        None => Ok(Vec::new()),
    }
}

#[tauri::command]
async fn get_engine_download(id: String, state: State<'_, Arc<AppState>>) -> Result<serde_json::Value, String> {
    let engine_opt = state.download_engine.lock().await;
    let engine_opt = engine_opt.as_ref().ok_or("Download engine not initialized")?;
    let engine_guard = engine_opt.read().await;
    let engine = engine_guard.as_ref().ok_or("Download engine not available")?;

    match engine.get_task(&id).await {
        Some(task) => Ok(serde_json::json!({
            "id": task.id,
            "url": task.url,
            "filename": task.filename,
            "save_path": task.save_path,
            "total_size": task.total_size,
            "downloaded": task.downloaded,
            "progress": if task.total_size > 0 { (task.downloaded as f64 / task.total_size as f64) * 100.0 } else { 0.0 },
            "speed": task.speed,
            "status": task.status.to_string(),
            "added_at": task.added_at,
            "file_type": task.file_type,
            "num_chunks": task.num_chunks,
            "speed_limit": task.speed_limit,
            "retry_count": task.retry_count,
            "referrer": task.referrer,
        })),
        None => Err(format!("Download not found: {}", id)),
    }
}

#[tauri::command]
async fn check_url(url: String) -> Result<serde_json::Value, String> {
    let result = download::probe::probe_url(&url, &url).await?;
    Ok(serde_json::json!({
        "code": if result.accepts_ranges { 206 } else { 200 },
        "filename": result.filename,
        "size": result.size,
        "supports_range": result.accepts_ranges,
        "content_type": result.content_type,
    }))
}

async fn resolve_file_size(url: &str, referrer: &str) -> u64 {
    match download::probe::probe_url_with_cookies(url, referrer, "").await {
        Ok(probe) => probe.size,
        Err(_) => 0,
    }
}

#[tauri::command]
async fn pick_folder(handle: AppHandle) -> Result<String, String> {
    handle.dialog().file().blocking_pick_folder()
        .ok_or_else(|| "No folder selected".to_string())
        .map(|path| path.to_string())
}

#[tauri::command]
async fn get_config(state: State<'_, Arc<AppState>>) -> Result<serde_json::Value, String> {
    let config = state.config.lock().unwrap();
    Ok(serde_json::json!({
        "code": 1,
        "config": {
            "selectedPreset": config.selected_preset,
            "speedPresets": config.speed_presets,
            "defaultDownloadFolder": config.default_download_folder,
            "defaultConnections": config.default_connections,
            "queues": config.queues,
            "blockedDomains": config.blocked_domains,
            "proxies": config.proxies,
            "applyUpdatesOnClose": config.apply_updates_on_close,
            "language": config.language,
        }
    }))
}

#[tauri::command]
async fn update_config(state: State<'_, Arc<AppState>>, key: String, value: serde_json::Value) -> Result<serde_json::Value, String> {
    let mut config = state.config.lock().unwrap();
    match key.as_str() {
        "selectedPreset" => if let Some(s) = value.as_str() { config.selected_preset = s.to_string(); },
        "defaultDownloadFolder" => if let Some(s) = value.as_str() { config.default_download_folder = s.to_string(); },
        "defaultConnections" => if let Some(n) = value.as_u64() { config.default_connections = n as usize; },
        "applyUpdatesOnClose" => if let Some(b) = value.as_bool() { config.apply_updates_on_close = b; },
        "language" => if let Some(s) = value.as_str() { config.language = s.to_string(); },
        "speedPresets" => {
            if let Some(obj) = value.as_object() {
                let mut map = std::collections::HashMap::new();
                for (k, v) in obj {
                    if let Some(n) = v.as_u64() {
                        map.insert(k.clone(), n);
                    }
                }
                config.speed_presets = map;
            }
        },
        _ => return Err(format!("Unknown config key: {}", key)),
    }
    
    // Save config
    if let Some(config_dir) = dirs::config_dir() {
        let app_dir = config_dir.join("velox-downloader");
        let _ = std::fs::create_dir_all(&app_dir);
        if let Ok(json) = serde_json::to_string_pretty(&*config) {
            let _ = std::fs::write(app_dir.join("config.json"), json);
        }
    }
    
    Ok(serde_json::json!({"code": 1, "message": "Config updated"}))
}

#[tauri::command]
async fn apply_tray_language(state: State<'_, Arc<AppState>>) -> Result<serde_json::Value, String> {
    // Pause all active downloads safely before applying the language change.
    let active_ids = {
        let engine_lock = state.download_engine.lock().await;
        let engine_arc = match engine_lock.as_ref() {
            Some(e) => e.clone(),
            None => return Ok(serde_json::json!({"code": 1, "message": "Engine not initialized"})),
        };
        let engine_guard = engine_arc.read().await;
        let engine = match engine_guard.as_ref() {
            Some(e) => e,
            None => return Ok(serde_json::json!({"code": 1, "message": "Engine not available"})),
        };
        engine.active_download_ids().await
    };

    for id in active_ids {
        let _ = engine_pause_download(id, state.clone()).await;
    }

    let language = state.config.lock().unwrap().language.clone();
    if let Some(handle) = state.app_handle.lock().unwrap().clone() {
        if let Some(tray) = handle.tray_by_id("main-tray") {
            let menu = build_tray_menu(&handle, &language).map_err(|e| e.to_string())?;
            tray.set_menu(Some(menu)).map_err(|e| e.to_string())?;
        }
    }

    Ok(serde_json::json!({
        "code": 1,
        "message": "Downloads paused. Tray language updated."
    }))
}

#[derive(Debug, Deserialize)]
pub struct BatchDownloadItem {
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub filename: Option<String>,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub chunks: Option<usize>,
    #[serde(default)]
    pub max_speed: Option<u64>,
    #[serde(default)]
    pub size: Option<u64>,
    #[serde(default)]
    pub referrer: Option<String>,
    #[serde(default)]
    pub cookies: Option<String>,
    #[serde(default)]
    pub pending_id: Option<String>,
}

#[tauri::command]
async fn add_batch_downloads(
    items: Vec<BatchDownloadItem>,
    state: State<'_, Arc<AppState>>,
) -> Result<serde_json::Value, String> {
    if items.is_empty() {
        return Err("No items to download".to_string());
    }

    let mut count: u64 = 0;
    let mut errors: Vec<String> = Vec::new();
    let mut accepted_ids: Vec<String> = Vec::new();
    let mut failed_pending: Vec<(String, String, String)> = Vec::new();

    for item in items {
        let url = item.url.trim().to_string();
        let pending_id = item.pending_id.clone();
        let referrer = item.referrer.unwrap_or_default();
        let cookies = item.cookies.unwrap_or_default();

        if !url.starts_with("http://") && !url.starts_with("https://") {
            errors.push(format!("Invalid URL: {}", url));
            if let Some(id) = pending_id {
                remove_pending_ids(&state, Some(&id), &url);
                failed_pending.push((id, url, referrer));
            }
            continue;
        }

        if let Some(ref id) = pending_id {
            if !state.active_pending.lock().unwrap().contains_key(id) {
                errors.push("Pending download was cancelled".to_string());
                continue;
            }
        }

        let referrer_for_fallback = referrer.clone();
        match pipeline_add_download(
            &state,
            url.clone(),
            item.filename,
            item.size.unwrap_or(0),
            "ui-batch",
            referrer,
            cookies,
            item.path,
        )
        .await
        {
            Ok(_) => {
                count += 1;
                if let Some(id) = pending_id {
                    remove_pending_ids(&state, Some(&id), &url);
                    accepted_ids.push(id);
                }
            }
            Err(e) => {
                errors.push(e);
                if let Some(id) = pending_id {
                    remove_pending_ids(&state, Some(&id), &url);
                    failed_pending.push((id, url, referrer_for_fallback));
                }
            }
        }
    }

    notify_downloads_accepted(&state, accepted_ids);
    for (id, url, referrer) in failed_pending {
        broadcast_to_extension(
            &state,
            &TunnelResponse {
                success: true,
                data: Some(serde_json::json!({
                    "type": "browser_download",
                    "id": id,
                    "url": url,
                    "referrer": referrer,
                })),
                error: None,
                request_id: None,
            },
        );
    }

    if count == 0 {
        return Err(format!("No downloads started: {}", errors.join(", ")));
    }

    Ok(serde_json::json!({
        "code": 1,
        "count": count,
        "errors": errors,
    }))
}

#[tauri::command]
async fn update_queues(queues: Vec<Queue>, state: tauri::State<'_, std::sync::Arc<AppState>>) -> Result<(), String> {
    let mut config = state.config.lock().unwrap();
    config.queues = queues;
    if let Some(config_dir) = dirs::config_dir() {
        let app_dir = config_dir.join("velox-downloader");
        let _ = std::fs::create_dir_all(&app_dir);
        if let Ok(json) = serde_json::to_string_pretty(&*config) {
            let _ = std::fs::write(app_dir.join("config.json"), json);
        }
    }
    Ok(())
}

// ========== NEW TAURI COMMANDS ==========

#[tauri::command]
async fn update_proxies(proxies: Vec<String>, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let mut config = state.config.lock().unwrap();
    config.proxies = proxies;
    if let Some(config_dir) = dirs::config_dir() {
        let app_dir = config_dir.join("velox-downloader");
        let _ = std::fs::create_dir_all(&app_dir);
        if let Ok(json) = serde_json::to_string_pretty(&*config) {
            let _ = std::fs::write(app_dir.join("config.json"), json);
        }
    }
    Ok(())
}

#[tauri::command]
async fn update_blocked_domains(domains: Vec<String>, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let mut config = state.config.lock().unwrap();
    config.blocked_domains = domains.clone();
    
    if let Some(config_dir) = dirs::config_dir() {
        let app_dir = config_dir.join("velox-downloader");
        let _ = std::fs::create_dir_all(&app_dir);
        if let Ok(json) = serde_json::to_string_pretty(&*config) {
            let _ = std::fs::write(app_dir.join("config.json"), json);
        }
    }
    
    broadcast_to_extension(&state, &TunnelResponse {
        success: true,
        data: Some(serde_json::json!({
            "type": "sync_blocked_domains",
            "blockedDomains": domains,
        })),
        error: None,
        request_id: None,
    });
    
    Ok(())
}

#[tauri::command]
async fn reject_pending_download(
    url: String,
    referrer: String,
    pending_id: Option<String>,
    state: State<'_, Arc<AppState>>,
) -> Result<(), String> {
    let removed = remove_pending_ids(&state, pending_id.as_deref(), &url);
    let notify_id = pending_id.or_else(|| removed.first().cloned());
    let mut data = serde_json::json!({
        "type": "browser_download",
        "url": url,
        "referrer": referrer,
    });
    if let Some(id) = notify_id {
        data["id"] = serde_json::json!(id);
    }
    broadcast_to_extension(&state, &TunnelResponse {
        success: true,
        data: Some(data),
        error: None,
        request_id: None,
    });
    Ok(())
}

#[tauri::command]
async fn update_task_url(id: String, new_url: String, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let engine_opt = state.download_engine.lock().await;
    let engine_opt = engine_opt.as_ref().ok_or("Download engine not initialized")?;
    let engine_guard = engine_opt.read().await;
    let engine = engine_guard.as_ref().ok_or("Download engine not available")?;
    engine.update_task_url(&id, &new_url).await
}

#[tauri::command]
async fn take_pending_downloads(
    handle: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<PendingDownload>, String> {
    let pending = {
        let mut queue = state.pending_downloads.lock().unwrap();
        std::mem::take(&mut *queue)
    };
    if !pending.is_empty() {
        if let Some(window) = handle.get_webview_window("main") {
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }
    Ok(pending)
}

#[tauri::command]
async fn set_taskbar_progress(status: String, progress: u64, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let app_handle = state.app_handle.lock().unwrap().clone().ok_or("App handle not available")?;
    let window = app_handle.get_webview_window("main").ok_or("Main window not found")?;
    let progress_status = match status.as_str() {
        "none" => ProgressBarStatus::None,
        "normal" => ProgressBarStatus::Normal,
        "paused" => ProgressBarStatus::Paused,
        "error" => ProgressBarStatus::Error,
        "indeterminate" => ProgressBarStatus::Indeterminate,
        _ => ProgressBarStatus::Normal,
    };
    window
        .set_progress_bar(ProgressBarState {
            status: Some(progress_status),
            progress: Some(progress),
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn clear_taskbar_progress(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let app_handle = state.app_handle.lock().unwrap().clone().ok_or("App handle not available")?;
    let window = app_handle.get_webview_window("main").ok_or("Main window not found")?;
    window
        .set_progress_bar(ProgressBarState {
            status: Some(ProgressBarStatus::None),
            progress: Some(0),
        })
        .map_err(|e| e.to_string())
}

// ========== OPEN URL IN BROWSER ==========

#[tauri::command]
async fn register_native_host() -> Result<String, String> {
    match register_native_messaging_host() {
        Ok(()) => Ok(format!(
            "Native messaging host registered. V1: denchmdangcaaghjoffnpincbhbfgjmk, V2: {}",
            V2_EXTENSION_ID
        )),
        Err(e) => Err(format!("Failed to register: {}", e)),
    }
}

#[tauri::command]
async fn open_url_in_browser(url: String) -> Result<(), String> {
    // Use Windows shell to open the URL in the default browser
    std::process::Command::new("cmd")
        .args(["/c", "start", "", &url])
        .spawn()
        .map_err(|e| format!("Failed to open browser: {}", e))?;
    Ok(())
}

// ========== NATIVE MESSAGING ==========

fn read_native_message() -> Result<Option<TunnelMessage>, String> {
    let mut length_buf = [0u8; 4];
    let bytes_read = std::io::stdin().read(&mut length_buf).map_err(|e| e.to_string())?;
    if bytes_read == 0 { return Ok(None); }
    
    let message_len = u32::from_le_bytes(length_buf) as usize;
    let mut message_buf = vec![0u8; message_len];
    std::io::stdin().read_exact(&mut message_buf).map_err(|e| e.to_string())?;

    let message: TunnelMessage = serde_json::from_slice(&message_buf).map_err(|e| e.to_string())?;
    Ok(Some(message))
}

fn write_native_message(response: &TunnelResponse) -> Result<(), String> {
    let json = serde_json::to_vec(response).map_err(|e| e.to_string())?;
    let length = (json.len() as u32).to_le_bytes();
    let mut stdout = std::io::stdout().lock();
    stdout.write_all(&length).map_err(|e| e.to_string())?;
    stdout.write_all(&json).map_err(|e| e.to_string())?;
    stdout.flush().map_err(|e| e.to_string())?;
    Ok(())
}

fn start_native_messaging(state: Arc<AppState>) {
    thread::spawn(move || {
        log::info!("Starting native messaging loop");
        state.direct_native_active.store(true, Ordering::SeqCst);
        while !state.shutdown_flag.load(Ordering::SeqCst) {
            match read_native_message() {
                Ok(Some(message)) => {
                    let state_clone = state.clone();
                    tauri::async_runtime::spawn(async move {
                        let response = process_native_message_async(&message, &state_clone, None).await;
                        let _ = write_native_message(&response);
                    });
                }
                Ok(None) => break,
                Err(e) => {
                    let _ = write_native_message(&TunnelResponse { success: false, data: None, error: Some(e), request_id: None });
                    break;
                }
            }
        }
        state.direct_native_active.store(false, Ordering::SeqCst);
        handle_native_channel_closed(&state, None);
    });
}

// Ahora la función de procesamiento es 100% asíncrona real y nativa
async fn process_native_message_async(
    message: &TunnelMessage,
    state: &Arc<AppState>,
    tunnel_id: Option<u64>,
) -> TunnelResponse {
    let req_id = message.request_id.clone();

    match message.msg_type.as_str() {
        "new_download" => {
            if let Some(url) = message.payload.get("url").and_then(|v| v.as_str()) {
                let extension_filename = message.payload.get("filename")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .map(|s| s.to_string());

                let size = message.payload.get("size")
                    .and_then(|v| v.as_u64())
                    .or_else(|| message.payload.get("totalBytes").and_then(|v| v.as_u64()))
                    .unwrap_or(0);

                let referrer = message.payload.get("referrer")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();

                let cookies = message.payload.get("cookies")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();

                // Probe the URL to get the real filename from Content-Disposition
                // (e.g. GitHub release assets redirect to a signed URL whose path
                // is a UUID, but Content-Disposition carries the true file name).
                // Do this before emitting pending-download so the frontend shows
                // the correct name in the options dialog.
                let probed = download::probe::probe_url_with_cookies(url, &referrer, &cookies).await.ok();

                let final_filename = match (&extension_filename, &probed) {
                    // If the extension gave us a name that looks URL-derived (no dot/extension)
                    // and the probe found a real filename via Content-Disposition, prefer it.
                    (Some(ext_name), Some(probe)) if probe.content_disposition.is_some()
                        && !ext_name.contains('.') =>
                        probe.filename.clone().or_else(|| Some(ext_name.clone())),
                    (Some(ext_name), _) => Some(ext_name.clone()),
                    (None, Some(probe)) => probe.filename.clone(),
                    (None, None) => None,
                };

                let final_size = if size == 0 {
                    probed.as_ref().map(|p| p.size).unwrap_or(0)
                } else {
                    size
                };

                let pending_id = message
                    .payload
                    .get("id")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());

                // Queue the pending download first: the webview may not be ready yet
                // when the app is cold-started by the browser (native message arrives
                // before Tauri setup / before the frontend registers its listener).
                let pending = PendingDownload {
                    id: pending_id.clone(),
                    url: url.to_string(),
                    filename: final_filename.clone(),
                    size: final_size,
                    referrer: referrer.clone(),
                    cookies: cookies.clone(),
                };
                state.pending_downloads.lock().unwrap().push(pending.clone());
                state
                    .active_pending
                    .lock()
                    .unwrap()
                    .insert(pending_id.clone(), (pending, tunnel_id));

                // Wake up the frontend if it is already running and show the window.
                if let Some(handle) = state.app_handle.lock().unwrap().clone() {
                    for window in handle.webview_windows().values() {
                        let _ = window.show();
                        let _ = window.unminimize();
                        let _ = window.set_focus();
                    }

                    let _ = handle.emit("pending-download", serde_json::json!({
                        "id": pending_id,
                        "url": url,
                        "filename": final_filename,
                        "size": final_size,
                        "referrer": referrer,
                        "cookies": cookies,
                    }));
                }
                TunnelResponse { success: true, data: None, error: None, request_id: req_id }
            } else {
                TunnelResponse { success: false, data: None, error: Some("Missing URL".to_string()), request_id: req_id }
            }
        }
        "sync_blocked_domains" => {
            if let Some(domains_val) = message.payload.get("blockedDomains").and_then(|v| v.as_array()) {
                let mut domains = Vec::new();
                for val in domains_val {
                    if let Some(s) = val.as_str() {
                        domains.push(s.to_string());
                    }
                }

                let mut config = state.config.lock().unwrap();
                config.blocked_domains = domains.clone();

                if let Some(config_dir) = dirs::config_dir() {
                    let app_dir = config_dir.join("velox-downloader");
                    let _ = std::fs::create_dir_all(&app_dir);
                    if let Ok(json) = serde_json::to_string_pretty(&*config) {
                        let _ = std::fs::write(app_dir.join("config.json"), json);
                    }
                }

                if let Some(handle) = state.app_handle.lock().unwrap().clone() {
                    let _ = handle.emit("blocked-domains-updated", domains);
                }
            }
            TunnelResponse { success: true, data: None, error: None, request_id: req_id }
        }
        "ping" => TunnelResponse { success: true, data: Some(serde_json::json!({"status": "ok"})), error: None, request_id: req_id },
        _ => TunnelResponse { success: false, data: None, error: Some("Unknown message".to_string()), request_id: req_id },
    }
}

// ========== TCP SERVER ==========

const TCP_PORT: u16 = 36777;
static NEXT_TUNNEL_ID: AtomicU64 = AtomicU64::new(1);

fn start_tcp_server(state: Arc<AppState>) {
    let listener = match TcpListener::bind(format!("127.0.0.1:{}", TCP_PORT)) {
        Ok(l) => l,
        Err(_) => return,
    };

    log::info!("Principal TCP Server listening on port {}", TCP_PORT);

    for stream in listener.incoming() {
        if let Ok(mut stream) = stream {
            let state_clone = state.clone();
            let tunnel_id = NEXT_TUNNEL_ID.fetch_add(1, Ordering::Relaxed);

            // Register this tunnel stream for spontaneous broadcast notifications
            if let Ok(stream_clone) = stream.try_clone() {
                let mut tunnels = state_clone.active_tunnels.lock().unwrap();
                tunnels.insert(tunnel_id, stream_clone);
            }

            tauri::async_runtime::spawn(async move {
                let mut reader = BufReader::new(&mut stream);
                let mut line = String::new();

                while let Ok(bytes) = reader.read_line(&mut line) {
                    if bytes == 0 { break; }

                    if let Ok(msg) = serde_json::from_str::<TunnelMessage>(&line) {
                        let response = process_native_message_async(&msg, &state_clone, Some(tunnel_id)).await;
                        let resp_line = match serde_json::to_string(&response) {
                            Ok(s) => format!("{}\n", s),
                            Err(_) => break,
                        };
                        if let Err(_) = reader.get_mut().write_all(resp_line.as_bytes()) {
                            break;
                        }
                        let _ = reader.get_mut().flush();
                    }
                    line.clear();
                }

                // Connection closed: remove the tunnel clone to avoid leaking sockets
                state_clone.active_tunnels.lock().unwrap().remove(&tunnel_id);
                handle_native_channel_closed(&state_clone, Some(tunnel_id));
            });
        }
    }
}

async fn init_download_engine(app_handle: AppHandle) -> Option<DownloadEngine> {
    let mut config = EngineConfig::default();
    config.app_handle = Some(app_handle);
    DownloadEngine::new(config).await.ok()
}

// ========== PROXY PROCESS ==========

fn run_as_proxy(mut stream: TcpStream) {
    let mut stream_clone = match stream.try_clone() {
        Ok(c) => c,
        Err(_) => return,
    };
    
    // Thread: TCP Stream -> Standard Output
    let read_handle = thread::spawn(move || {
        let mut reader = BufReader::new(&mut stream_clone);
        let mut line = String::new();
        while let Ok(bytes) = reader.read_line(&mut line) {
            if bytes == 0 { break; }
            if let Ok(resp) = serde_json::from_str::<TunnelResponse>(&line) {
                if let Err(_) = write_native_message(&resp) {
                    break;
                }
            }
            line.clear();
        }
        // The main app closed the TCP tunnel (normal quit or crash). The browser still
        // keeps our stdin open, so exit the proxy process now to close stdout/stdin and
        // let the extension see the native port disconnect immediately.
        std::process::exit(0);
    });
    
    // Thread: Standard Input -> TCP Stream
    while let Ok(Some(msg)) = read_native_message() {
        if let Ok(line) = serde_json::to_string(&msg) {
            if let Err(_) = stream.write_all(format!("{}\n", line).as_bytes()) {
                break;
            }
            let _ = stream.flush();
        }
    }
    
    let _ = stream.shutdown(std::net::Shutdown::Both);
    let _ = read_handle.join();
}

// ========== NATIVE MESSAGING HOST AUTO-REGISTRATION ==========
// V2 extension ID is deterministic (derived from manifest.json key)
const V2_EXTENSION_ID: &str = "cbfpdonghfmphhkgeffddlkglkkgjen";

fn register_native_messaging_host() -> std::io::Result<()> {
    crate::native_host::register_current_exe()
}

fn unregister_native_messaging_host() {
    match crate::native_host::unregister() {
        Ok(()) => println!("Native messaging host unregistered."),
        Err(e) => eprintln!("Failed to unregister native messaging host: {}", e),
    }
}

fn launch_cli_commands(args: &[String]) -> bool {
    // Check for CLI flags before Tauri initialization
    if args.iter().any(|a| a == "--register-native-host") {
        println!("Registering native messaging host...");
        match register_native_messaging_host() {
            Ok(()) => {
                println!("Native messaging host registered successfully.");
                println!("Extension IDs configured: V1 (denchmdangcaaghjoffnpincbhbfgjmk), V2 ({})", V2_EXTENSION_ID);
            }
            Err(e) => eprintln!("Failed to register native messaging host: {}", e),
        }
        return true;
    }

    if args.iter().any(|a| a == "--unregister-native-host") {
        unregister_native_messaging_host();
        return true;
    }

    if args.iter().any(|a| a == "--check-native-host") {
        print!("{}", crate::native_host::check_status());
        return true;
    }

    false
}


#[cfg(target_os = "windows")]
fn configure_webview2() {
    let args = [
        // 1. Apagar motor de audio y medios (no rompe animaciones CSS)
        "--mute-audio",
        "--disable-audio-output",
        "--disable-audio-input",
        "--autoplay-policy=document-user-activation-required",

        // 2. Desactivar telemetría, PDF, SmartScreen y servicios de Edge
        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,MediaSessionService,HardwareMediaKeyHandling,AudioServiceOutOfProcess",
        "--disable-background-networking",
        "--disable-component-update",
        "--disable-domain-reliability",
        "--disable-sync",
        "--no-pings",

        // 3. Reducir procesos en segundo plano y uso de caché en disco
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
        "--disk-cache-size=10485760", // Limita caché de red en disco a 10 MB
        "--js-flags=--max-old-space-size=32 --optimize-for-size",
    ].join(" ");

    std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", args);
}

// ========== MAIN ENTRY POINT ==========

fn build_tray_menu<R: tauri::Runtime, M: tauri::Manager<R>>(
    app: &M,
    language: &str,
) -> Result<tauri::menu::Menu<R>, Box<dyn std::error::Error>> {
    let t = |key_en: &str, key_es: &str| -> String {
        if language == "es" { key_es.to_string() } else { key_en.to_string() }
    };

    let showhide = tauri::menu::MenuItemBuilder::with_id("showhide", &t("Hide", "Ocultar")).build(app)?;
    let settings_item = tauri::menu::MenuItemBuilder::with_id("settings", &t("Settings", "Configuración")).build(app)?;
    let check_updates_item = tauri::menu::MenuItemBuilder::with_id("check_updates", &t("Check for updates", "Buscar actualizaciones")).build(app)?;
    let quit_item = tauri::menu::MenuItemBuilder::with_id("quit", &t("Quit", "Salir")).build(app)?;

    let menu = tauri::menu::MenuBuilder::new(app)
        .item(&showhide)
        .item(&settings_item)
        .item(&check_updates_item)
        .separator()
        .item(&quit_item)
        .build()?;

    Ok(menu)
}

fn main() {
    let args: Vec<String> = std::env::args().collect();

    // Handle explicit CLI commands before any Tauri/Proxy logic
    if launch_cli_commands(&args) {
        return;
    }

    let launched_by_browser = args.len() > 1 && (
        args[1].starts_with("chrome-extension://") ||
        args[1].starts_with("firefox-extension://") ||
        args[1].contains("com.velox.downloader")
    );

    // 1. Detección de Instancia 1 (Principal) vs Instancia 2 (Proxy)
    if let Ok(stream) = TcpStream::connect(format!("127.0.0.1:{}", TCP_PORT)) {
        // Encontró otra instancia: se ejecuta silenciosamente como Proxy
        run_as_proxy(stream);
        return;
    }

    // 2. Si llegó aquí, es la Instancia Principal
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();

    // Auto-registro dinámico
    let _ = register_native_messaging_host();

    let app_state = Arc::new(AppState::default());

    // Mark whether the browser launched us — used to start hidden
    if launched_by_browser {
        app_state.launched_by_browser.store(true, Ordering::Relaxed);
    }

    // Iniciar native messaging directo de stdio solo si fue abierto por el navegador
    if launched_by_browser {
        start_native_messaging(app_state.clone());
    }

    // Iniciar servidor TCP en hilo de fondo para futuros Proxies
    let tcp_state = app_state.clone();
    thread::spawn(move || { start_tcp_server(tcp_state); });

    #[cfg(target_os = "windows")]
    configure_webview2();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(updater::UpdateManager::default())
        .setup(|app| {
            let state = app.state::<Arc<AppState>>();
            *state.app_handle.lock().unwrap() = Some(app.handle().clone());

            // ---------- System tray ----------

            let config = state.config.lock().unwrap();
            let language = config.language.clone();
            drop(config);

            let tray_menu = build_tray_menu(app.handle(), &language)?;

            let _tray = tauri::tray::TrayIconBuilder::with_id("main-tray")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Velox Downloader")
                .menu(&tray_menu)
                .show_menu_on_left_click(true)
                .on_menu_event(move |app_handle, event| {
                    match event.id().as_ref() {
                        "showhide" => {
                            if let Some(window) = app_handle.get_webview_window("main") {
                                let is_visible = window.is_visible().unwrap_or(false);
                                if is_visible {
                                    let _ = window.hide();
                                } else {
                                    let _ = window.show();
                                    let _ = window.unminimize();
                                    let _ = window.set_focus();
                                }
                            }
                        }
                        "settings" => {
                            if let Some(window) = app_handle.get_webview_window("main") {
                                let _ = window.show();
                                let _ = window.unminimize();
                                let _ = window.set_focus();
                                let _ = app_handle.emit("tray-open-settings", ());
                            }
                        }
                        "check_updates" => {
                            let handle = app_handle.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = crate::updater::check_and_download(handle, true).await;
                            });
                        }
                        "quit" => {
                            let apply_on_close = {
                                let state = app_handle.state::<Arc<AppState>>();
                                notify_app_closing(&state, "normal");
                                let config = state.config.lock().unwrap();
                                config.apply_updates_on_close
                            };
                            if apply_on_close && crate::updater::is_update_ready(app_handle) {
                                if let Err(e) = crate::updater::spawn_update_installer() {
                                    log::error!("Could not apply update on close: {}", e);
                                }
                            }
                            app_handle.exit(0);
                        }
                        _ => {}
                    }
                })
                .on_tray_icon_event(move |_tray_icon, event| {
                    match event {
                        tauri::tray::TrayIconEvent::DoubleClick { .. } => {
                            if let Some(window) = _tray_icon.app_handle().get_webview_window("main") {
                                let is_visible = window.is_visible().unwrap_or(false);
                                if is_visible {
                                    let _ = window.hide();
                                } else {
                                    let _ = window.show();
                                    let _ = window.unminimize();
                                    let _ = window.set_focus();
                                }
                            }
                        }
                        _ => {}
                    }
                })
                .build(app)?;

            // ---------- Window close → hide to tray ----------
            if let Some(window) = app.get_webview_window("main") {
                let w = window.clone();
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = w.hide();
                    }
                });

                // Start hidden if launched by browser
                if state.launched_by_browser.load(Ordering::Relaxed) {
                    let _ = window.hide();
                }
            }

            let state_clone = app.state::<Arc<AppState>>().inner().clone();
            let app_handle = app.handle().clone();

            // ---------- Background updater (startup + every 6 hours) ----------
            let updater_handle = app_handle.clone();
            tauri::async_runtime::spawn(async move {
                let _ = crate::updater::check_and_download(updater_handle.clone(), false).await;
                let mut update_interval = interval(TokioDuration::from_secs(6 * 60 * 60));
                update_interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
                loop {
                    update_interval.tick().await;
                    let _ = crate::updater::check_and_download(updater_handle.clone(), false).await;
                }
            });

            // Clone handles for the taskbar monitor before they are moved into the engine init spawn
            let monitor_app_handle = app_handle.clone();
            let monitor_state = state_clone.clone();

            tauri::async_runtime::spawn(async move {
                if let Some(engine) = init_download_engine(app_handle.clone()).await {
                    let cp_dir = crate::download::checkpoint::get_default_checkpoint_dir();
                    let cp_manager = crate::download::checkpoint::CheckpointManager::new(cp_dir);
                    if let Ok(task_ids) = cp_manager.list_checkpoints().await {
                        for id in task_ids {
                            // Only restore checkpoints whose partial file physically exists.
                            // Checkpoints whose .part was deleted (e.g. manual deletion,
                            // disk cleanup, or a failed move) would otherwise appear briefly
                            // and then vanish when the resume attempt fails.
                            if !cp_manager.get_part_file(&id).await.is_some() {
                                // Remove the orphaned meta file so it never shows up.
                                let _ = cp_manager.cleanup_checkpoint(&id).await;
                                continue;
                            }
                            if let Ok(Some(task)) = cp_manager.load_checkpoint(&id).await {
                                engine.add_existing_task(task).await;
                            }
                        }
                    }
                    *state_clone.download_engine.lock().await = Some(Arc::new(RwLock::new(Some(engine))));
                }
            });

            // ---------- Taskbar progress monitor ----------
            tauri::async_runtime::spawn(async move {
                let mut interval = interval(TokioDuration::from_millis(250));
                interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

                // Último estado enviado, para no repetir llamadas innecesarias
                let mut last: Option<(u8, u64)> = None; // (status_id, progress)

                loop {
                    interval.tick().await;

                    let engine_opt = { monitor_state.download_engine.lock().await.clone() };
                    let Some(engine_arc) = engine_opt else { continue };

                    let (downloaded, total, active, error) = {
                        let guard = engine_arc.read().await;
                        let Some(engine) = guard.as_ref() else { continue };
                        engine.taskbar_snapshot()
                    };

                    let (status, progress): (ProgressBarStatus, u64) = if !active {
                        (ProgressBarStatus::None, 0)
                    } else if total == 0 {
                        // Tamaño desconocido: barra indeterminada en vez de 0 %
                        (ProgressBarStatus::Indeterminate, 0)
                    } else {
                        let p = ((downloaded as f64 / total as f64) * 100.0).min(100.0) as u64;
                        (
                            if error { ProgressBarStatus::Error } else { ProgressBarStatus::Normal },
                            p,
                        )
                    };

                    let status_id = match status {
                        ProgressBarStatus::None => 0u8,
                        ProgressBarStatus::Normal => 1,
                        ProgressBarStatus::Indeterminate => 2,
                        ProgressBarStatus::Paused => 3,
                        ProgressBarStatus::Error => 4,
                    };

                    if last == Some((status_id, progress)) {
                        continue;
                    }
                    last = Some((status_id, progress));

                    if let Some(window) = monitor_app_handle.get_webview_window("main") {
                        let _ = window.set_progress_bar(ProgressBarState {
                            status: Some(status),
                            progress: Some(progress),
                        });
                    }
                }
            });
            Ok(())
        })
        .manage(app_state)
        .invoke_handler(tauri::generate_handler![
            add_download,
            confirm_download,
            get_downloads,
            pause_download,
            resume_download,
            start_download,
            engine_pause_download,
            engine_resume_download,
            engine_cancel_download,
            remove_download,
            check_files_exist,
            set_download_speed,
            set_global_speed_limit,
            set_max_concurrent,
            get_engine_downloads,
            get_engine_download,
            check_url,
            get_file_icon,
            get_config,
            update_config,
            apply_tray_language,
            add_batch_downloads,
            update_queues,
            pick_folder,
            update_proxies,
            update_blocked_domains,
            reject_pending_download,
            update_task_url,
            updater::check_for_updates,
            updater::get_update_status,
            updater::apply_update,
            take_pending_downloads,
            set_taskbar_progress,
            clear_taskbar_progress,
            register_native_host,
            open_url_in_browser
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}