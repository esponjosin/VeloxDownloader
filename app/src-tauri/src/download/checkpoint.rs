use crate::download::task::{ChunkInfo, ChunkInfoSerde, DownloadStatus, DownloadTask};
use anyhow::{Context, Result};
use std::path::PathBuf;
use tokio::fs;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

/// Checkpoint metadata stored in .meta file.
/// Uses ChunkInfoSerde for serializable chunk snapshots since ChunkInfo
/// contains Arc-wrapped sync primitives that can't derive Serialize.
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
    #[serde(default)]
    pub cookies: String,
}

impl CheckpointData {
    /// Create checkpoint from DownloadTask, converting chunks to serializable form.
    pub async fn from_task(task: &DownloadTask) -> Self {
        let mut chunks_serde = Vec::with_capacity(task.chunks.len());
        let mut total_downloaded: u64 = 0;
        for chunk in &task.chunks {
            let cs = chunk.to_serde().await;
            total_downloaded += cs.downloaded;
            chunks_serde.push(cs);
        }
        Self {
            task_id: task.id.clone(),
            url: task.url.clone(),
            filename: task.filename.clone(),
            save_path: task.save_path.clone(),
            total_size: task.total_size,
            downloaded: total_downloaded,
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
            cookies: task.cookies.clone(),
        }
    }
}

/// Convert a CheckpointData back to DownloadTask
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

        let chunks: Vec<ChunkInfo> = data.chunks.iter().map(|cs| cs.to_runtime()).collect();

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
            cookies: data.cookies,
            is_paused: std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false)),
            speed_limit_atomic: std::sync::Arc::new(std::sync::atomic::AtomicU64::new(
                data.speed_limit,
            )),
        }
    }
}

/// Checkpoint manager for saving and loading download state
pub struct CheckpointManager {
    base_dir: PathBuf,
}

#[allow(dead_code)]
impl CheckpointManager {
    pub fn new(base_dir: PathBuf) -> Self {
        Self { base_dir }
    }

    /// Get the path for a checkpoint file
    fn get_meta_path(&self, task_id: &str) -> PathBuf {
        self.base_dir.join(format!("{}.meta", task_id))
    }

    /// Get the path for the partial download file
    fn get_part_path(&self, task_id: &str) -> PathBuf {
        self.base_dir.join(format!("{}.part", task_id))
    }

    /// Save checkpoint for a download task
    pub async fn save_checkpoint(&self, task: &DownloadTask) -> Result<()> {
        // Ensure base directory exists
        fs::create_dir_all(&self.base_dir)
            .await
            .context("Failed to create checkpoint directory")?;

        let meta_path = self.get_meta_path(&task.id);
        let checkpoint = CheckpointData::from_task(task).await;

        // Serialize and write metadata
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

    /// Load checkpoint for a download task
    pub async fn load_checkpoint(&self, task_id: &str) -> Result<Option<DownloadTask>> {
        let meta_path = self.get_meta_path(task_id);

        if !meta_path.exists() {
            return Ok(None);
        }

        let mut file = fs::File::open(&meta_path)
            .await
            .context("Failed to open meta file")?;
        let mut contents = String::new();
        file.read_to_string(&mut contents)
            .await
            .context("Failed to read meta file")?;

        let checkpoint: CheckpointData =
            serde_json::from_str(&contents).context("Failed to parse meta file")?;

        Ok(Some(DownloadTask::from(checkpoint)))
    }

    /// Check if a checkpoint exists for a task
    pub async fn has_checkpoint(&self, task_id: &str) -> bool {
        self.get_meta_path(task_id).exists()
    }

    /// Get the partial file path if it exists
    pub async fn get_part_file(&self, task_id: &str) -> Option<PathBuf> {
        let part_path = self.get_part_path(task_id);
        if part_path.exists() {
            Some(part_path)
        } else {
            None
        }
    }

    /// Remove checkpoint files for a completed/cancelled download
    pub async fn cleanup_checkpoint(&self, task_id: &str) -> Result<()> {
        let meta_path = self.get_meta_path(task_id);
        let part_path = self.get_part_path(task_id);

        if meta_path.exists() {
            fs::remove_file(&meta_path)
                .await
                .context("Failed to remove meta file")?;
        }

        if part_path.exists() {
            fs::remove_file(&part_path)
                .await
                .context("Failed to remove part file")?;
        }

        log::debug!("Cleaned up checkpoint for task {}", task_id);

        Ok(())
    }

    /// Get total size of downloaded data in .part file
    pub async fn get_part_file_size(&self, task_id: &str) -> Result<u64> {
        let part_path = self.get_part_path(task_id);

        if part_path.exists() {
            let metadata = fs::metadata(&part_path)
                .await
                .context("Failed to get part file metadata")?;
            Ok(metadata.len())
        } else {
            Ok(0)
        }
    }

    /// List all checkpoint files in the directory
    pub async fn list_checkpoints(&self) -> Result<Vec<String>> {
        let mut entries = fs::read_dir(&self.base_dir)
            .await
            .context("Failed to read checkpoint directory")?;
        let mut task_ids = Vec::new();

        while let Some(entry) = entries
            .next_entry()
            .await
            .context("Failed to read directory entry")?
        {
            let path = entry.path();
            if let Some(ext) = path.extension() {
                if ext == "meta" {
                    if let Some(stem) = path.file_stem() {
                        if let Some(id) = stem.to_str() {
                            task_ids.push(id.to_string());
                        }
                    }
                }
            }
        }

        Ok(task_ids)
    }

    /// Rename .part file to final filename (on completion)
    pub async fn finalize_download(&self, task_id: &str, final_filename: &str) -> Result<PathBuf> {
        let part_path = self.get_part_path(task_id);
        let final_path = self.base_dir.join(final_filename);

        if part_path.exists() {
            fs::rename(&part_path, &final_path)
                .await
                .context("Failed to rename part file")?;
        }

        // Clean up meta file
        self.cleanup_checkpoint(task_id).await?;

        Ok(final_path)
    }
}

/// Get default checkpoint directory inside the app's config folder.
/// Stores checkpoints centrally, out of the user's view.
pub fn get_default_checkpoint_dir() -> PathBuf {
    let mut path = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
    path.push("velox-downloader");
    path.push("checkpoints");
    path
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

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

        // Clean temp dir
        let _ = fs::remove_dir(temp_dir).await;
    }
}
