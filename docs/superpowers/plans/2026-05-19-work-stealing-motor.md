# Dynamic Work-Stealing Download Motor — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace static chunk partitioning with dynamic work-stealing motor + single-threaded I/O actor to eliminate HDD thrashing and enable backpressure.

**Architecture:** ChunkInfo fields become Arc-wrapped atomics for cross-worker mutation. One bounded mpsc channel + one I/O actor per download replaces per-chunk file handles. Work-stealing monitor scans every 500ms, splits slowest chunk at midpoint (min 20MB remaining), spawns thief worker.

**Tech Stack:** Rust, Tokio async runtime, reqwest HTTP streams, tokio::sync::mpsc bounded channels

---

## File Map

| File | Action | Responsibility |
|------|--------|---------------|
| `download/task.rs` | Modify | ChunkInfo atomics, DiskWritePacket, ChunkInfoSerde bridge |
| `download/io_writer.rs` | **Create** | Single-threaded disk I/O actor |
| `download/chunk.rs` | Modify | New `download_chunk_dynamic` via channel |
| `download/engine.rs` | Modify | Rewrite `start_download`, add `monitor_and_balance_work` |
| `download/checkpoint.rs` | Modify | Use `ChunkInfoSerde` in `CheckpointData` |
| `download/mod.rs` | Modify | Wire `io_writer` module, update exports |

---

### Task 1: Refactor ChunkInfo with atomic types

**Files:**
- Modify: `app/src-tauri/src/download/task.rs:40-67` (ChunkInfo struct and impl)
- Add: New types at top of file after imports

- [ ] **Step 1: Rewrite ChunkInfo with Arc-wrapped fields**

Replace lines 40-67 (`ChunkInfo` struct and `impl ChunkInfo`) with:

```rust
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use tokio::sync::Mutex;

/// Information about a download chunk with thread-safe boundaries for work-stealing.
/// end is Mutex-protected to allow dynamic shrinking by the work-stealing monitor.
/// downloaded and completed are atomic for lock-free reads from progress monitor.
#[derive(Debug, Clone)]
pub struct ChunkInfo {
    pub index: usize,
    pub start: u64,
    /// Mutex-protected end boundary — monitor may shrink this during work-stealing
    pub end: Arc<Mutex<u64>>,
    /// Atomically-tracked bytes downloaded by this chunk worker
    pub downloaded: Arc<AtomicU64>,
    /// Atomically-set completion flag
    pub completed: Arc<AtomicBool>,
}

impl ChunkInfo {
    pub fn new(index: usize, start: u64, end: u64) -> Self {
        Self {
            index,
            start,
            end: Arc::new(Mutex::new(end)),
            downloaded: Arc::new(AtomicU64::new(0)),
            completed: Arc::new(AtomicBool::new(false)),
        }
    }

    /// Create ChunkInfo from serde snapshot (for checkpoint resume)
    pub fn from_serde(s: &ChunkInfoSerde) -> Self {
        Self {
            index: s.index,
            start: s.start,
            end: Arc::new(Mutex::new(s.end)),
            downloaded: Arc::new(AtomicU64::new(s.downloaded)),
            completed: Arc::new(AtomicBool::new(s.completed)),
        }
    }

    /// Remaining bytes to download for this chunk (reads end under lock)
    pub async fn remaining_bytes(&self) -> u64 {
        if self.completed.load(Ordering::Relaxed) {
            return 0;
        }
        let end_val = *self.end.lock().await;
        let current_pos = self.start + self.downloaded.load(Ordering::Relaxed);
        if end_val > current_pos {
            end_val - current_pos
        } else {
            0
        }
    }
}
```

- [ ] **Step 2: Remove old remaining_bytes method**

Remove the old `remaining_bytes` method from the `impl ChunkInfo` block that uses `self.end - self.start` — it's replaced by the async version above.

- [ ] **Step 3: Add DiskWritePacket struct**

Insert after `ChunkInfo` impl block:

```rust
/// Packet sent from network chunk workers to the I/O actor via bounded channel.
/// Contains the absolute byte offset within the .part file and the data payload.
#[derive(Debug)]
pub struct DiskWritePacket {
    pub offset: u64,
    pub data: Vec<u8>,
}
```

- [ ] **Step 4: Add ChunkInfoSerde bridge struct**

Insert after `DiskWritePacket`:

```rust
/// Serializable mirror of ChunkInfo for checkpoint persistence.
/// ChunkInfo itself cannot derive Serialize/Deserialize because it contains
/// Arc-wrapped sync primitives. Convert at save/load boundaries.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChunkInfoSerde {
    pub index: usize,
    pub start: u64,
    pub end: u64,
    pub downloaded: u64,
    pub completed: bool,
}

impl ChunkInfo {
    /// Convert runtime ChunkInfo to serializable form.
    /// Requires the current end value read under lock.
    pub async fn to_serde(&self) -> ChunkInfoSerde {
        let end_val = *self.end.lock().await;
        ChunkInfoSerde {
            index: self.index,
            start: self.start,
            end: end_val,
            downloaded: self.downloaded.load(Ordering::Relaxed),
            completed: self.completed.load(Ordering::Relaxed),
        }
    }
}

impl ChunkInfoSerde {
    /// Convert serializable form back to runtime ChunkInfo.
    pub fn to_runtime(&self) -> ChunkInfo {
        ChunkInfo::from_serde(self)
    }
}
```

- [ ] **Step 5: Verify task.rs compiles**

```bash
cd app && cargo check --manifest-path src-tauri/Cargo.toml 2>&1 | head -30
```

Expected: No errors in task.rs. There may be errors in other files that reference the old ChunkInfo fields (downloaded, completed, end). Those are fixed in subsequent tasks.

- [ ] **Step 6: Commit**

```bash
git add app/src-tauri/src/download/task.rs
git commit -m "refactor: ChunkInfo with Arc atomics, add DiskWritePacket and ChunkInfoSerde

BREAKING: ChunkInfo fields end/downloaded/completed are now Arc-wrapped.
Added DiskWritePacket for channel-based I/O.
Added ChunkInfoSerde as serializable bridge for checkpoints."
```

---

### Task 2: Create single-threaded I/O actor

**Files:**
- Create: `app/src-tauri/src/download/io_writer.rs`
- Modify: `app/src-tauri/src/download/mod.rs` (wire new module)

- [ ] **Step 1: Create io_writer.rs**

New file at `app/src-tauri/src/download/io_writer.rs`:

```rust
//! Single-threaded disk I/O actor for sequential writes.
//! One actor per .part file. Receives DiskWritePacket via bounded mpsc channel.
//! Fuses contiguous blocks in-memory before writing to minimize HDD seeks.

use crate::download::task::DiskWritePacket;
use tokio::fs::OpenOptions;
use tokio::io::{AsyncSeekExt, AsyncWriteExt, BufWriter, SeekFrom};

const WRITE_BUF_SIZE: usize = 16 * 1024 * 1024; // 16MB internal BufWriter

/// Spawn an I/O actor that owns the exclusive file handle for a .part file.
/// Returns the sender handle for chunk workers to submit write packets.
pub fn spawn_io_actor(
    file_path: String,
) -> tokio::sync::mpsc::Sender<DiskWritePacket> {
    let (tx, mut rx) = tokio::sync::mpsc::channel::<DiskWritePacket>(32);

    tokio::spawn(async move {
        let file = match OpenOptions::new()
            .create(true)
            .write(true)
            .open(&file_path)
            .await
        {
            Ok(f) => f,
            Err(e) => {
                log::error!("[IO ACTOR] Failed to open {}: {}", file_path, e);
                return;
            }
        };

        let mut writer = BufWriter::with_capacity(WRITE_BUF_SIZE, file);

        while let Some(mut packet) = rx.recv().await {
            // Contiguous block fusion: if the next queued packet appends cleanly
            // to our current payload, merge them in memory and skip an extra seek+write.
            loop {
                match rx.try_recv() {
                    Ok(next_packet) => {
                        let current_end = packet.offset + packet.data.len() as u64;
                        if current_end == next_packet.offset {
                            packet.data.extend(next_packet.data);
                            // Keep trying — might have more contiguous packets
                        } else {
                            // Non-contiguous: re-enqueue and stop fusing
                            if tx.try_send(next_packet).is_err() {
                                // Channel closed or full — write what we have
                            }
                            break;
                        }
                    }
                    Err(_) => break, // No more queued packets right now
                }
            }

            let offset = packet.offset;
            if let Err(e) = writer.seek(SeekFrom::Start(offset)).await {
                log::error!("[IO ACTOR] Seek to {} failed: {}", offset, e);
                continue;
            }
            if let Err(e) = writer.write_all(&packet.data).await {
                log::error!("[IO ACTOR] Write at {} failed: {}", offset, e);
            }
        }

        if let Err(e) = writer.flush().await {
            log::error!("[IO ACTOR] Final flush failed: {}", e);
        }
        log::info!("[IO ACTOR] I/O actor exiting for {}", file_path);
    });

    tx
}
```

- [ ] **Step 2: Wire io_writer into module tree**

Edit `app/src-tauri/src/download/mod.rs` — add `io_writer` to the module list:

```rust
// Download module wiring for the embedded Rust engine
pub mod checkpoint;
pub mod chunk;
pub mod engine;
pub mod io_writer;
pub mod task;

// Re-export for easier access from main.rs
pub use engine::{DownloadProgressPayload, Engine};
pub use task::{infer_file_type, ChunkInfo, ChunkInfoSerde, DiskWritePacket, DownloadStatus, DownloadTask};
```

- [ ] **Step 3: Verify module compiles**

```bash
cd app && cargo check --manifest-path src-tauri/Cargo.toml 2>&1 | head -20
```

Expected: No errors in io_writer.rs or mod.rs. Other files may still have errors from ChunkInfo field changes — fixed next.

- [ ] **Step 4: Commit**

```bash
git add app/src-tauri/src/download/io_writer.rs app/src-tauri/src/download/mod.rs
git commit -m "feat: single-threaded I/O actor with contiguous block fusion"
```

---

### Task 3: Rewrite chunk downloader with backpressure

**Files:**
- Modify: `app/src-tauri/src/download/chunk.rs` (full rewrite of download function)

- [ ] **Step 1: Read current chunk.rs for context**

The current `download_chunk_with_progress` (lines 28-207) handles HTTP Range request, opens its own file handle, writes via BufWriter, speed limits. The replacement drops file ownership and uses the channel.

- [ ] **Step 2: Replace download_chunk_with_progress with download_chunk_dynamic**

Replace the entire function body (lines 28-207 of chunk.rs, from `pub async fn download_chunk_with_progress` to the closing `}` before the `#[derive(Clone, Serialize)]` struct) with:

```rust
use crate::download::task::{ChunkInfo, DiskWritePacket};
use futures_util::StreamExt;
use reqwest::Client;
use reqwest::header::{
    ACCEPT,
    ACCEPT_ENCODING,
    ACCEPT_LANGUAGE,
    CONNECTION,
    RANGE,
    REFERER,
    USER_AGENT,
};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;

/// Download a dynamic chunk whose end boundary may be shrunk by the work-stealing monitor.
/// Sends received bytes to the I/O actor via bounded channel instead of writing directly.
/// Suspends when channel is full (backpressure from slow disk).
pub async fn download_chunk_dynamic(
    chunk_info: ChunkInfo,
    url: String,
    client: Arc<Client>,
    disk_tx: tokio::sync::mpsc::Sender<DiskWritePacket>,
    total_downloaded: Arc<AtomicU64>,
    is_paused: Arc<AtomicBool>,
    speed_limit_per_task: Arc<AtomicU64>,
    num_chunks_in_task: usize,
    chunk_progress: Arc<AtomicU64>,
) {
    let start_range = chunk_info.start + chunk_info.downloaded.load(Ordering::SeqCst);

    // Read initial end boundary under lock
    let end_range = { *chunk_info.end.lock().await };

    if start_range >= end_range {
        chunk_info.completed.store(true, Ordering::SeqCst);
        return;
    }

    let mut req = client
        .get(&url)
        .header(
            USER_AGENT,
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36",
        )
        .header(ACCEPT, "*/*")
        .header(ACCEPT_LANGUAGE, "en-US,en;q=0.9")
        .header(ACCEPT_ENCODING, "identity")
        .header(CONNECTION, "keep-alive")
        .header(REFERER, &url)
        .header(RANGE, format!("bytes={}-{}", start_range, end_range));

    let response = match req.send().await {
        Ok(r) => r,
        Err(e) => {
            log::error!("Chunk {} request failed: {}", chunk_info.index, e);
            return;
        }
    };

    let status = response.status();
    match status.as_u16() {
        206 => {}
        200 => {
            log::warn!("Server ignored range request for chunk {}", chunk_info.index);
            return;
        }
        _ => {
            log::error!("Chunk {} invalid status: {}", chunk_info.index, status);
            return;
        }
    }

    let mut stream = response.bytes_stream();
    let mut window_bytes: u64 = 0;
    let mut window_start = tokio::time::Instant::now();
    let window_duration = tokio::time::Duration::from_millis(250);

    while let Some(chunk) = stream.next().await {
        // --- Pause check ---
        if is_paused.load(Ordering::Relaxed) {
            return;
        }

        let data = match chunk {
            Ok(c) => c,
            Err(e) => {
                log::error!("Chunk {} stream error: {}", chunk_info.index, e);
                return;
            }
        };

        let len = data.len() as u64;

        // --- Work-stealing boundary check ---
        let current_offset = chunk_info.start + chunk_info.downloaded.load(Ordering::SeqCst);
        let allowed_end = *chunk_info.end.lock().await;

        let bytes_to_write = if current_offset + len > allowed_end {
            // Our range was shrunk by work-stealing monitor — truncate to new boundary
            let safe_len = (allowed_end.saturating_sub(current_offset)) as usize;
            if safe_len == 0 {
                // Already past the boundary, exit gracefully
                return;
            }
            let safe_bytes = data[..safe_len].to_vec();

            // Backpressure: suspend if I/O actor is backed up
            if disk_tx
                .send(DiskWritePacket {
                    offset: current_offset,
                    data: safe_bytes,
                })
                .await
                .is_err()
            {
                log::error!("Chunk {} I/O actor channel closed", chunk_info.index);
                return;
            }

            let actual_len = safe_len as u64;
            chunk_info.downloaded.fetch_add(actual_len, Ordering::SeqCst);
            total_downloaded.fetch_add(actual_len, Ordering::Relaxed);
            chunk_progress.store(chunk_info.downloaded.load(Ordering::SeqCst), Ordering::Relaxed);

            // Work was stolen — exit this worker
            log::info!(
                "Chunk {} boundary shrunk, exiting (wrote {} stolen bytes)",
                chunk_info.index,
                actual_len
            );
            return;
        } else {
            // Normal send — full data within our boundary
            if disk_tx
                .send(DiskWritePacket {
                    offset: current_offset,
                    data: data.to_vec(),
                })
                .await
                .is_err()
            {
                log::error!("Chunk {} I/O actor channel closed", chunk_info.index);
                return;
            }
            len
        };

        chunk_info.downloaded.fetch_add(bytes_to_write, Ordering::SeqCst);
        total_downloaded.fetch_add(bytes_to_write, Ordering::Relaxed);
        chunk_progress.store(chunk_info.downloaded.load(Ordering::SeqCst), Ordering::Relaxed);

        // --- Speed limiting ---
        let task_limit = speed_limit_per_task.load(Ordering::Relaxed);
        if task_limit > 0 && num_chunks_in_task > 0 {
            let chunk_limit = task_limit / num_chunks_in_task as u64;
            let window_limit = chunk_limit / 4;
            window_bytes += bytes_to_write;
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

    // Mark completed if we naturally reached the current boundary
    let end_at_finish = *chunk_info.end.lock().await;
    if chunk_info.start + chunk_info.downloaded.load(Ordering::SeqCst) >= end_at_finish {
        chunk_info.completed.store(true, Ordering::SeqCst);
    }

    log::info!(
        "Chunk {} finished ({} bytes)",
        chunk_info.index,
        chunk_info.downloaded.load(Ordering::SeqCst)
    );
}
```

- [ ] **Step 3: Remove old download_chunk_with_progress**

Delete the old function completely. Also remove the `ChunkProgress` struct (lines 19-24) and the old `WRITE_BUF_SIZE` constant (line 27) — no longer needed.

- [ ] **Step 4: Update chunk.rs imports**

The file header imports (lines 1-17) should now be:

```rust
use crate::download::task::{ChunkInfo, DiskWritePacket};
use futures_util::StreamExt;
use reqwest::Client;
use reqwest::header::{
    ACCEPT,
    ACCEPT_ENCODING,
    ACCEPT_LANGUAGE,
    CONNECTION,
    RANGE,
    REFERER,
    USER_AGENT,
};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
```

Remove: `serde` imports, `tokio::fs::OpenOptions`, `tokio::io::{AsyncSeekExt, AsyncWriteExt, BufWriter, SeekFrom}`.

- [ ] **Step 5: Verify compiles**

```bash
cd app && cargo check --manifest-path src-tauri/Cargo.toml 2>&1
```

Expected: Errors in engine.rs and checkpoint.rs (still reference old ChunkInfo field access and old function signature). No errors in chunk.rs.

- [ ] **Step 6: Commit**

```bash
git add app/src-tauri/src/download/chunk.rs
git commit -m "refactor: download_chunk_dynamic with backpressure via bounded channel

Replaces download_chunk_with_progress. Drops file handle ownership.
Sends DiskWritePacket via mpsc channel to I/O actor.
Checks shared end boundary for work-stealing truncation.
Suspends on channel backpressure when disk is slow."
```

---

### Task 4: Update checkpoint for ChunkInfoSerde

**Files:**
- Modify: `app/src-tauri/src/download/checkpoint.rs`

- [ ] **Step 1: Update CheckpointData to use ChunkInfoSerde**

In checkpoint.rs, change the `chunks` field type and the conversion impls:

Replace the `CheckpointData` struct (lines 10-27) with:

```rust
use crate::download::task::{ChunkInfo, ChunkInfoSerde, DownloadStatus, DownloadTask};

#[derive(serde::Serialize, serde::Deserialize)]
pub struct CheckpointData {
    pub task_id: String,
    pub url: String,
    pub filename: String,
    pub save_path: String,
    pub total_size: u64,
    pub downloaded: u64,
    pub status: String,
    pub num_chunks: usize,
    /// Serializable chunk snapshots (ChunkInfo cannot be serialized directly)
    pub chunks: Vec<ChunkInfoSerde>,
    pub added_at: String,
    pub file_type: String,
    pub speed_limit: u64,
    pub retry_count: usize,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub referrer: String,
}
```

- [ ] **Step 2: Update From<&DownloadTask> for CheckpointData**

Replace the impl block (lines 29-48) with:

```rust
impl CheckpointData {
    /// Create checkpoint from DownloadTask, converting chunks to serializable form.
    pub async fn from_task(task: &DownloadTask) -> Self {
        let mut chunks_serde = Vec::with_capacity(task.chunks.len());
        for chunk in &task.chunks {
            chunks_serde.push(chunk.to_serde().await);
        }
        Self {
            task_id: task.id.clone(),
            url: task.url.clone(),
            filename: task.filename.clone(),
            save_path: task.save_path.clone(),
            total_size: task.total_size,
            downloaded: task.downloaded,
            status: task.status.to_string(),
            num_chunks: task.num_chunks,
            chunks: chunks_serde,
            added_at: task.added_at.clone(),
            file_type: task.file_type.clone(),
            speed_limit: task.speed_limit,
            retry_count: task.retry_count,
            created_at: chrono::Utc::now().to_rfc3339(),
            updated_at: chrono::Utc::now().to_rfc3339(),
            referrer: task.referrer.clone(),
        }
    }
}
```

- [ ] **Step 3: Update From<CheckpointData> for DownloadTask**

Replace the impl block (lines 52-91) with:

```rust
impl From<CheckpointData> for DownloadTask {
    fn from(data: CheckpointData) -> Self {
        let status = match data.status.as_str() {
            "pending" => DownloadStatus::Pending,
            "downloading" => DownloadStatus::Paused,
            "paused" => DownloadStatus::Paused,
            "completed" => DownloadStatus::Completed,
            s if s.starts_with("failed") => DownloadStatus::Failed(s.to_string()),
            "cancelled" => DownloadStatus::Cancelled,
            _ => DownloadStatus::Pending,
        };

        let chunks = data.chunks.iter().map(|cs| cs.to_runtime()).collect();

        Self {
            id: data.task_id,
            url: data.url,
            filename: data.filename,
            save_path: data.save_path,
            total_size: data.total_size,
            downloaded: data.downloaded,
            progress: if data.total_size > 0 {
                (data.downloaded as f32 / data.total_size as f32) * 100.0
            } else {
                0.0
            },
            status,
            speed: 0,
            added_at: data.added_at,
            file_type: data.file_type,
            num_chunks: data.num_chunks,
            chunks,
            error_message: None,
            retry_count: data.retry_count,
            speed_limit: data.speed_limit,
            referrer: data.referrer,
            is_paused: std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false)),
            speed_limit_atomic: std::sync::Arc::new(std::sync::atomic::AtomicU64::new(
                data.speed_limit,
            )),
        }
    }
}
```

- [ ] **Step 4: Update save_checkpoint to use async conversion**

The `save_checkpoint` method calls `CheckpointData::from(task)` which was the trait `From`. Now it's `from_task` which is async. Change `CheckpointData::from(task)` to `CheckpointData::from_task(task).await` in `save_checkpoint` (line 121):

```rust
pub async fn save_checkpoint(&self, task: &DownloadTask) -> Result<()> {
    fs::create_dir_all(&self.base_dir)
        .await
        .context("Failed to create checkpoint directory")?;

    let meta_path = self.get_meta_path(&task.id);
    let checkpoint = CheckpointData::from_task(task).await;

    let json =
        serde_json::to_string_pretty(&checkpoint).context("Failed to serialize checkpoint")?;

    let mut file = fs::File::create(&meta_path)
        .await
        .context("Failed to create meta file")?;

    file.write_all(json.as_bytes())
        .await
        .context("Failed to write meta file")?;

    file.flush().await?;

    log::debug!("Saved checkpoint for task {} at {:?}", task.id, meta_path);

    Ok(())
}
```

- [ ] **Step 5: Update test for new API**

The test at lines 282-306 calls `DownloadTask::new` with old signature and calls `manager.save_checkpoint(&task)`. Update:

```rust
#[tokio::test]
async fn test_checkpoint_save_load() {
    let temp_dir = env::temp_dir().join("velox_test_checkpoints");
    let manager = CheckpointManager::new(temp_dir.clone());

    let task = DownloadTask::new(
        "test-id".to_string(),
        "https://example.com/file.zip".to_string(),
        "file.zip".to_string(),
        temp_dir.join("file.zip").to_string_lossy().to_string(),
        8,
        String::new(),
    );

    // Save checkpoint
    manager.save_checkpoint(&task).await.unwrap();

    // Load checkpoint
    let loaded = manager.load_checkpoint("test-id").await.unwrap();
    assert!(loaded.is_some());

    // Cleanup
    manager.cleanup_checkpoint("test-id").await.unwrap();

    let _ = fs::remove_dir(temp_dir).await;
}
```

- [ ] **Step 6: Verify compiles**

```bash
cd app && cargo check --manifest-path src-tauri/Cargo.toml 2>&1
```

Expected: No errors in checkpoint.rs. Errors remain in engine.rs (calls old chunk function).

- [ ] **Step 7: Commit**

```bash
git add app/src-tauri/src/download/checkpoint.rs
git commit -m "refactor: checkpoint uses ChunkInfoSerde for serialization

ChunkInfo can't derive Serialize with Arc fields. Added ChunkInfoSerde
bridge struct and async conversion from_task() for CheckpointData."
```

---

### Task 5: Rewrite engine start_download and add monitor_and_balance_work

**Files:**
- Modify: `app/src-tauri/src/download/engine.rs` (major rewrite of `start_download`)

- [ ] **Step 1: Update engine imports**

Replace the imports section (lines 1-13) with:

```rust
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use futures::stream::{self, StreamExt};
use reqwest::Client;
use tauri::{AppHandle, Emitter};
use tokio::sync::RwLock;

use crate::download::chunk;
use crate::download::io_writer;
use crate::download::task::{ChunkInfo, DiskWritePacket, DownloadStatus, DownloadTask};
```

- [ ] **Step 2: Add ChunkRegistry type alias**

After the imports, add:

```rust
/// Shared registry of active chunks for a download task.
/// Workers read chunk list; work-stealing monitor mutates it.
type ChunkRegistry = Arc<RwLock<Vec<ChunkInfo>>>;
```

- [ ] **Step 3: Rewrite start_download method**

Replace the existing `start_download` method (lines 183-548 — the entire method body) with:

```rust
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
                    .open(&part_path)
                    .await
                {
                    Ok(file) => {
                        let _ = file.set_len(active_total).await;
                    }
                    Err(e) => log::warn!("Could not open file for pre-allocation: {}", e),
                }
            }
        }

        // --- Spawn I/O Actor ---
        let disk_tx = io_writer::spawn_io_actor(part_path.clone());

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
            // Rehydrate from checkpoint — convert old static chunks to dynamic
            let mut rehydrated = Vec::with_capacity(pre_existing_chunks.len());
            for old in &pre_existing_chunks {
                initial_downloaded += old.downloaded;
                let mut dyn_chunk = ChunkInfo::new(old.index, old.start, old.end);
                dyn_chunk.downloaded.store(old.downloaded, Ordering::Relaxed);
                if old.completed {
                    dyn_chunk.completed.store(true, Ordering::Relaxed);
                }
                rehydrated.push(dyn_chunk);
            }
            rehydrated
        };

        let chunk_registry: ChunkRegistry = Arc::new(RwLock::new(final_chunks));
        let total_downloaded = Arc::new(AtomicU64::new(initial_downloaded));
        let total_downloaded_clone = total_downloaded.clone();

        // Store chunk registry in task state
        {
            let mut tasks = engine.tasks.write().await;
            if let Some(task) = tasks.get_mut(&id_clone) {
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
        let downloads_map = engine.downloads.clone();
        let monitor_total_downloaded = total_downloaded.clone();
        let monitor_chunk_registry = chunk_registry.clone();
        let filename_monitor = filename.clone();

        tokio::spawn(async move {
            let mut last_bytes = monitor_total_downloaded.load(Ordering::Relaxed);
            let mut interval = tokio::time::interval(Duration::from_millis(250));
            let mut speed_samples: Vec<u64> = Vec::with_capacity(8);
            let mut smoothed_speed: u64 = 0;

            loop {
                interval.tick().await;

                let current_bytes = monitor_total_downloaded.load(Ordering::Relaxed);
                let delta_bytes = current_bytes.saturating_sub(last_bytes);
                let instant_speed = (delta_bytes as f64 / 0.25) as u64;

                speed_samples.push(instant_speed);
                if speed_samples.len() > 8 {
                    speed_samples.remove(0);
                }
                if !speed_samples.is_empty() {
                    smoothed_speed =
                        speed_samples.iter().sum::<u64>() / speed_samples.len() as u64;
                }

                let remaining_bytes = active_total.saturating_sub(current_bytes);
                let remaining = if smoothed_speed > 0 {
                    remaining_bytes / smoothed_speed
                } else {
                    u64::MAX
                };

                let progress = if active_total > 0 {
                    ((current_bytes as f64 / active_total as f64) * 100.0).min(100.0) as u8
                } else {
                    0
                };

                let mut current_status = "DOWNLOADING".to_string();
                {
                    let mut map = downloads_map.lock().unwrap();
                    if let Some(state) = map.get_mut(&download_id_monitor) {
                        state.downloaded = current_bytes;
                        state.last_speed = smoothed_speed;
                        if current_bytes >= active_total && active_total > 0 {
                            state.status = "COMPLETED".to_string();
                        }
                        current_status = state.status.clone();
                    }
                }

                let current_chunk_progress: Vec<u64> = {
                    let registry = monitor_chunk_registry.read().await;
                    registry
                        .iter()
                        .map(|c| c.downloaded.load(Ordering::Relaxed))
                        .collect()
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
        let client = Arc::new(
            Client::builder()
                .connect_timeout(Duration::from_secs(30))
                .read_timeout(Duration::from_secs(60))
                .tcp_keepalive(Duration::from_secs(30))
                .pool_max_idle_per_host(num_chunks + 4)
                .http1_only()
                .build()
                .expect("Failed to create HTTP client"),
        );

        let speed_limit_atomic = {
            let tasks = engine.tasks.read().await;
            if let Some(t) = tasks.get(&id_clone) {
                t.speed_limit_atomic.clone()
            } else {
                Arc::new(AtomicU64::new(0))
            }
        };

        // Single progress atomic per chunk for lightweight tracking
        let chunk_progress_vec: Vec<Arc<AtomicU64>> = {
            let registry = chunk_registry.read().await;
            registry.iter().map(|_| Arc::new(AtomicU64::new(0))).collect()
        };

        // Launch initial chunk workers
        {
            let registry = chunk_registry.read().await;
            for chunk_info in registry.iter() {
                if chunk_info.completed.load(Ordering::Relaxed) || active_total == 0 {
                    continue;
                }

                let chunk = chunk_info.clone();
                let chunk_url = url.clone();
                let chunk_client = client.clone();
                let chunk_total = total_downloaded.clone();
                let chunk_paused = is_paused_flag.clone();
                let chunk_speed = speed_limit_atomic.clone();
                let chunk_tx = disk_tx.clone();
                let idx = chunk.index;
                let progress_atom = chunk_progress_vec[idx].clone();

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
                        progress_atom,
                    )
                    .await;
                });
            }
        }

        // --- Work-Stealing Monitor ---
        let monitor_id = id_clone.clone();
        let monitor_registry = chunk_registry.clone();
        let monitor_url = url.clone();
        let monitor_client = client.clone();
        let monitor_total = total_downloaded.clone();
        let monitor_paused = is_paused_flag.clone();
        let monitor_speed = speed_limit_atomic.clone();
        let monitor_tx = disk_tx.clone();
        let monitor_engine = engine.clone();
        let monitor_active_total = active_total;
        let monitor_progress_vec = chunk_progress_vec.clone();

        tokio::spawn(async move {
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

                // Count active workers and find target for stealing
                let mut has_idle = false;
                let mut target_idx: Option<usize> = None;
                let mut max_remaining: u64 = 0;

                {
                    let registry = monitor_registry.read().await;
                    for (i, chunk) in registry.iter().enumerate() {
                        let remaining = chunk.remaining_bytes().await;
                        if remaining > max_remaining {
                            max_remaining = remaining;
                            target_idx = Some(i);
                        }
                        if chunk.completed.load(Ordering::Relaxed) {
                            has_idle = true;
                        }
                    }
                }

                // Work-stealing: if work available and large enough, split and spawn thief
                if let Some(tgt_idx) = target_idx {
                    if max_remaining >= 20 * 1024 * 1024 {
                        // 20MB threshold
                        let thief = {
                            let registry = monitor_registry.read().await;
                            let target = &registry[tgt_idx];
                            let target_end_guard = target.end.lock().await;
                            let current_pos =
                                target.start + target.downloaded.load(Ordering::SeqCst);
                            let midpoint = current_pos + (max_remaining / 2);
                            let original_end = *target_end_guard;

                            drop(target_end_guard); // release before mutable ops

                            // Shrink original chunk
                            {
                                let mut end_guard = target.end.lock().await;
                                *end_guard = midpoint;
                            }

                            // Create thief chunk config
                            ChunkInfo {
                                index: registry.len(),
                                start: midpoint,
                                end: Arc::new(tokio::sync::Mutex::new(original_end)),
                                downloaded: Arc::new(AtomicU64::new(0)),
                                completed: Arc::new(AtomicBool::new(false)),
                            }
                        };

                        // Add thief to registry
                        {
                            let mut registry = monitor_registry.write().await;
                            registry.push(thief.clone());
                        }

                        log::info!(
                            "WORK-STEALING: Split chunk {} at byte {}. Thief chunk {} covers bytes {}-{}. Remaining: {} bytes",
                            tgt_idx,
                            thief.start,
                            thief.index,
                            thief.start,
                            *thief.end.lock().await,
                            max_remaining / 2,
                        );

                        // Spawn thief worker
                        let thief_url = monitor_url.clone();
                        let thief_client = monitor_client.clone();
                        let thief_tx = monitor_tx.clone();
                        let thief_total = monitor_total.clone();
                        let thief_paused = monitor_paused.clone();
                        let thief_speed = monitor_speed.clone();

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
                                progress,
                            )
                            .await;
                        });
                    }
                }
            }
        });

        // Wait for all chunks to complete via periodic check
        loop {
            tokio::time::sleep(Duration::from_millis(500)).await;

            let all_done = {
                let registry = chunk_registry.read().await;
                registry
                    .iter()
                    .all(|c| c.completed.load(Ordering::Relaxed))
            };

            let is_cancelled = {
                let tasks = engine.tasks.read().await;
                matches!(
                    tasks.get(&id_clone).map(|t| t.status.clone()),
                    Some(DownloadStatus::Cancelled) | None
                )
            };

            if is_cancelled {
                return;
            }

            if all_done {
                break;
            }
        }

        let final_downloaded = total_downloaded.load(Ordering::Relaxed);

        // Update task state
        {
            let mut tasks = engine.tasks.write().await;
            if let Some(task) = tasks.get_mut(&id_clone) {
                task.downloaded = final_downloaded;
                if final_downloaded >= monitor_active_total && monitor_active_total > 0 {
                    task.status = DownloadStatus::Completed;
                }
                // Sync chunks back to task for checkpoint
                let registry = chunk_registry.read().await;
                // Note: chunks stored as legacy Vec<ChunkInfo> for compatibility
                // Full dynamic checkpoint migration deferred
                task.chunks = registry.clone();
            }
        }

        if final_downloaded >= monitor_active_total && monitor_active_total > 0 {
            // Complete: rename .part
            let _ = tokio::fs::rename(&part_path, &save_path).await;

            let cp_dir = crate::download::checkpoint::get_default_checkpoint_dir();
            let cp_manager = crate::download::checkpoint::CheckpointManager::new(cp_dir);
            let _ = cp_manager.cleanup_checkpoint(&id_clone).await;

            let mut map = engine.downloads.lock().unwrap();
            if let Some(state) = map.get_mut(&id_clone) {
                state.status = "COMPLETED".to_string();
            }
        } else {
            engine.save_checkpoint(&id_clone).await;
        }
    });

    Ok(())
}
```

- [ ] **Step 4: Mark old chunk function references in engine.rs as handled**

Verify there are no remaining references to `chunk::download_chunk_with_progress` in engine.rs:

```bash
cd app && grep -n "download_chunk_with_progress" src-tauri/src/download/engine.rs
```

Expected: no matches.

- [ ] **Step 5: Verify entire project compiles**

```bash
cd app && cargo build --manifest-path src-tauri/Cargo.toml 2>&1
```

Expected: Full compile. If errors, fix and repeat.

- [ ] **Step 6: Commit**

```bash
git add app/src-tauri/src/download/engine.rs
git commit -m "refactor: dynamic work-stealing download engine with I/O actor

Replaced static 16-chunk parallel download with:
- Bounded mpsc channel (cap 32) per download
- Single I/O actor per .part file (no HDD thrashing)
- Work-stealing monitor: splits slowest chunk at midpoint (20MB min)
- Backpressure: network streams suspend when disk channel is full"
```

---

### Task 6: Run tests and final verification

**Files:** None modified

- [ ] **Step 1: Run Rust tests**

```bash
cd app && cargo test --manifest-path src-tauri/Cargo.toml 2>&1
```

Expected: All tests pass (rate_limiter, retry, checkpoint tests).

- [ ] **Step 2: Run TypeScript check on frontend**

```bash
cd app && npm run build 2>&1
```

Expected: No TypeScript errors. Frontend doesn't depend on download internals.

- [ ] **Step 3: Build extension**

```bash
cd extension-v2 && npm run build 2>&1
```

Expected: No errors.

- [ ] **Step 4: Manual smoke test checklist**

- [ ] Start the app: `cd app && cargo tauri dev`
- [ ] Add a download via UI (URL dialog)
- [ ] Verify download starts, shows progress, completes
- [ ] Verify `.part` file renamed to final filename on completion
- [ ] Pause and resume a download
- [ ] Cancel a download
- [ ] Trigger a download from the extension
- [ ] Check logs for `WORK-STEALING` events (may or may not appear depending on chunk speed variance)

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "test: verify work-stealing engine compiles and tests pass"
```
