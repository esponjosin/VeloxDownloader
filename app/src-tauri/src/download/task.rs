//! Download engine types and state definitions for VeloxDownloader V2

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use tokio::sync::Mutex;

/// Status of a download task (serializable via DownloadStatusSerde)
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum DownloadStatus {
    Pending,
    Downloading,
    Paused,
    Completed,
    Failed(String),
    Cancelled,
}

impl Default for DownloadStatus {
    fn default() -> Self {
        Self::Pending
    }
}

impl std::fmt::Display for DownloadStatus {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Pending => write!(f, "pending"),
            Self::Downloading => write!(f, "downloading"),
            Self::Paused => write!(f, "paused"),
            Self::Completed => write!(f, "completed"),
            Self::Failed(msg) => write!(f, "failed: {}", msg),
            Self::Cancelled => write!(f, "cancelled"),
        }
    }
}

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
    /// Atomically-set failure flag (network error, channel closed, etc.)
    pub failed: Arc<AtomicBool>,
    /// Server did not support HTTP Range — fallback to full download needed
    pub range_not_supported: Arc<AtomicBool>,
}

impl ChunkInfo {
    pub fn new(index: usize, start: u64, end: u64) -> Self {
        Self {
            index,
            start,
            end: Arc::new(Mutex::new(end)),
            downloaded: Arc::new(AtomicU64::new(0)),
            completed: Arc::new(AtomicBool::new(false)),
            failed: Arc::new(AtomicBool::new(false)),
            range_not_supported: Arc::new(AtomicBool::new(false)),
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
            failed: Arc::new(AtomicBool::new(s.failed)),
            range_not_supported: Arc::new(AtomicBool::new(s.range_not_supported)),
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

/// Packet sent from network chunk workers to the I/O actor via bounded channel.
/// Contains the absolute byte offset within the .part file and the data payload.
#[derive(Debug)]
pub struct DiskWritePacket {
    pub offset: u64,
    pub data: Vec<u8>,
}

/// Serializable mirror of ChunkInfo for checkpoint persistence.
/// ChunkInfo cannot derive Serialize/Deserialize because it contains
/// Arc-wrapped sync primitives. Convert at save/load boundaries.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChunkInfoSerde {
    pub index: usize,
    pub start: u64,
    pub end: u64,
    pub downloaded: u64,
    pub completed: bool,
    #[serde(default)]
    pub failed: bool,
    #[serde(default)]
    pub range_not_supported: bool,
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
            failed: self.failed.load(Ordering::Relaxed),
            range_not_supported: self.range_not_supported.load(Ordering::Relaxed),
        }
    }
}

impl ChunkInfoSerde {
    /// Convert serializable form back to runtime ChunkInfo.
    pub fn to_runtime(&self) -> ChunkInfo {
        ChunkInfo::from_serde(self)
    }
}

/// Download task structure
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadTask {
    pub id: String,
    pub url: String,
    pub filename: String,
    pub save_path: String,
    pub total_size: u64,
    pub downloaded: u64,
    pub progress: f32,
    pub status: DownloadStatus,
    pub speed: u64,
    pub added_at: String,
    pub file_type: String,
    pub num_chunks: usize,
    #[serde(skip, default = "Vec::new")]
    pub chunks: Vec<ChunkInfo>,
    pub error_message: Option<String>,
    pub retry_count: usize,
    /// Custom speed limit for this download (bytes/sec), 0 = unlimited
    pub speed_limit: u64,
    /// Page URL that originated this download (for CDN link regeneration)
    #[serde(default)]
    pub referrer: String,
    /// Browser cookies for the download domain (forwarded from extension)
    #[serde(default)]
    pub cookies: String,
    /// Cancellation flag for pausing the download gracefully
    #[serde(skip, default = "default_is_paused")]
    pub is_paused: Arc<AtomicBool>,
    /// Live atomic reference for the speed limit so the chunk loop can read it
    #[serde(skip, default = "default_speed_limit_atomic")]
    pub speed_limit_atomic: Arc<AtomicU64>,
}

fn default_is_paused() -> Arc<AtomicBool> {
    Arc::new(AtomicBool::new(false))
}

fn default_speed_limit_atomic() -> Arc<AtomicU64> {
    Arc::new(AtomicU64::new(0))
}

impl DownloadTask {
    pub fn new(
        id: String,
        url: String,
        filename: String,
        save_path: String,
        num_chunks: usize,
        referrer: String,
    ) -> Self {
        let file_type = infer_file_type(&filename);
        Self {
            id,
            url,
            filename,
            save_path,
            total_size: 0,
            downloaded: 0,
            progress: 0.0,
            status: DownloadStatus::Pending,
            speed: 0,
            added_at: chrono::Utc::now().to_rfc3339(),
            file_type,
            num_chunks,
            chunks: Vec::new(),
            error_message: None,
            retry_count: 0,
            speed_limit: 0,
            referrer,
            cookies: String::new(),
            is_paused: Arc::new(AtomicBool::new(false)),
            speed_limit_atomic: Arc::new(AtomicU64::new(0)),
        }
    }

    pub fn update_progress(&mut self) {
        if self.total_size > 0 {
            self.progress = (self.downloaded as f32 / self.total_size as f32) * 100.0;
        }
    }

    pub fn is_active(&self) -> bool {
        matches!(self.status, DownloadStatus::Downloading)
    }

    pub fn can_resume(&self) -> bool {
        match &self.status {
            DownloadStatus::Paused => true,
            DownloadStatus::Failed(_) | DownloadStatus::Cancelled => self.downloaded > 0,
            _ => false,
        }
    }
}

/// Infer file type from extension
pub fn infer_file_type(filename: &str) -> String {
    let lower = filename.to_lowercase();
    let ext = lower.split('.').last().unwrap_or("");

    match ext {
        "jpg" | "jpeg" | "png" | "gif" | "bmp" | "svg" | "webp" | "ico" | "avif" => "image",
        "mp4" | "avi" | "mkv" | "mov" | "wmv" | "flv" | "webm" | "m4v" => "video",
        "mp3" | "wav" | "aac" | "flac" | "ogg" | "wma" | "m4a" => "audio",
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "txt" | "odt" | "rtf" => {
            "document"
        }
        "zip" | "rar" | "7z" | "tar" | "gz" | "bz2" | "xz" | "iso" | "cab" => "compressed",
        "exe" | "msi" | "dmg" | "deb" | "rpm" => "executable",
        "js" | "ts" | "py" | "rs" | "go" | "java" | "c" | "cpp" | "h" | "hpp" => "code",
        "html" | "css" | "json" | "xml" | "yaml" | "yml" => "config",
        _ => "other",
    }
    .to_string()
}

