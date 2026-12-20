//! Single-threaded disk I/O actor for sequential writes.
//! One actor per .part file. Receives DiskWritePacket via bounded mpsc channel.
//! Returns a JoinHandle that resolves when all data is flushed to disk.
//! Reports I/O errors via a watch channel so the engine can propagate them.

use crate::download::task::DiskWritePacket;
use tokio::fs::OpenOptions;
use tokio::io::{AsyncSeekExt, AsyncWriteExt, BufWriter, SeekFrom};
use tokio::task::JoinHandle;

// Note: the I/O actor seeks before every write, which flushes the BufWriter.
// Keep this buffer small: it is allocated per active download and a huge
// buffer would just waste RAM without improving throughput.
const WRITE_BUF_SIZE: usize = 64 * 1024; // 64KB internal BufWriter
const WRITE_CHANNEL_CAPACITY: usize = 16;

/// I/O error that occurred during disk operations.
#[derive(Debug, Clone)]
pub struct IoError {
    pub offset: u64,
    pub operation: String,
    pub message: String,
}

/// Spawn an I/O actor that owns the exclusive file handle for a .part file.
/// Returns (sender, error_watcher, join_handle).
/// - Drop all senders and await the join handle to guarantee all data is flushed.
/// - Check error_watcher after completion to detect disk errors.
///
/// Channel capacity is 16 slots (~up to ~1MB max inflight at 64KB payloads).
pub fn spawn_io_actor(
    file_path: String,
) -> (
    tokio::sync::mpsc::Sender<DiskWritePacket>,
    tokio::sync::watch::Receiver<Option<IoError>>,
    JoinHandle<()>,
) {
    let (tx, mut rx) = tokio::sync::mpsc::channel::<DiskWritePacket>(WRITE_CHANNEL_CAPACITY);
    let (err_tx, err_rx) = tokio::sync::watch::channel::<Option<IoError>>(None);

    let handle = tokio::spawn(async move {
        let file = match OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(false)
            .open(&file_path)
            .await
        {
            Ok(f) => f,
            Err(e) => {
                let _ = err_tx.send(Some(IoError {
                    offset: 0,
                    operation: "open".into(),
                    message: e.to_string(),
                }));
                return;
            }
        };

        let mut writer = BufWriter::with_capacity(WRITE_BUF_SIZE, file);

        while let Some(packet) = rx.recv().await {
            let offset = packet.offset;
            if let Err(e) = writer.seek(SeekFrom::Start(offset)).await {
                let _ = err_tx.send(Some(IoError {
                    offset,
                    operation: "seek".into(),
                    message: e.to_string(),
                }));
                return;
            }
            if let Err(e) = writer.write_all(&packet.data).await {
                let _ = err_tx.send(Some(IoError {
                    offset,
                    operation: "write".into(),
                    message: e.to_string(),
                }));
                return;
            }
        }

        if let Err(e) = writer.flush().await {
            let _ = err_tx.send(Some(IoError {
                offset: 0,
                operation: "flush".into(),
                message: e.to_string(),
            }));
            return;
        }
        log::info!("[IO ACTOR] Flushed and exiting for {}", file_path);
    });

    (tx, err_rx, handle)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::download::task::DiskWritePacket;

    #[test]
    fn test_io_actor_write_integrity() {
        let tmp = std::env::temp_dir().join("velox_test_io_actor.dat");
        let _ = std::fs::remove_file(&tmp);

        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            let (tx, _err_rx, handle) = spawn_io_actor(tmp.to_string_lossy().to_string());
            tx.send(DiskWritePacket { offset: 0, data: b"AAAA".to_vec() }).await.unwrap();
            tx.send(DiskWritePacket { offset: 2000, data: b"BBBB".to_vec() }).await.unwrap();
            tx.send(DiskWritePacket { offset: 1000, data: b"CCCC".to_vec() }).await.unwrap();
            drop(tx);
            handle.await.unwrap();

            let data = std::fs::read(&tmp).unwrap();
            assert_eq!(&data[0..4], b"AAAA");
            assert_eq!(&data[1000..1004], b"CCCC");
            assert_eq!(&data[2000..2004], b"BBBB");
            let _ = std::fs::remove_file(&tmp);
        });
    }

    #[test]
    fn test_io_actor_overlapping_writes() {
        let tmp = std::env::temp_dir().join("velox_test_io_overlap.dat");
        let _ = std::fs::remove_file(&tmp);

        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            let (tx, _err_rx, handle) = spawn_io_actor(tmp.to_string_lossy().to_string());
            tx.send(DiskWritePacket { offset: 0, data: vec![0u8; 100] }).await.unwrap();
            tx.send(DiskWritePacket { offset: 50, data: vec![1u8; 10] }).await.unwrap();
            drop(tx);
            handle.await.unwrap();

            let data = std::fs::read(&tmp).unwrap();
            assert_eq!(data[0], 0);
            assert_eq!(data[50], 1);
            assert_eq!(data[60], 0);
            let _ = std::fs::remove_file(&tmp);
        });
    }
}
