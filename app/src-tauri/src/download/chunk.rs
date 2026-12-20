use crate::download::rate_limiter;
use crate::download::task::{ChunkInfo, DiskWritePacket};
use crate::download::headers;
use crate::download::retry::{retry_operation, RetryableError};
use crate::download::strategy::HostStrategy;
use futures_util::StreamExt;
use reqwest::Client;
use reqwest::header::HeaderMap;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;

/// Download a dynamic chunk whose end boundary may be shrunk by the work-stealing monitor.
/// Sends received bytes to the I/O actor via bounded channel instead of writing directly.
/// Suspends when channel is full (backpressure from slow disk).
/// Retries 429 rate-limit responses with exponential backoff.
#[allow(clippy::too_many_arguments)]
pub async fn download_chunk_dynamic(
    chunk_info: ChunkInfo,
    url: String,
    client: Arc<Client>,
    disk_tx: tokio::sync::mpsc::Sender<DiskWritePacket>,
    total_downloaded: Arc<AtomicU64>,
    is_paused: Arc<AtomicBool>,
    _speed_limit_per_task: Arc<AtomicU64>,
    _num_chunks_in_task: usize,
    _active_chunks: Arc<AtomicUsize>,
    chunk_progress: Arc<AtomicU64>,
    error_slot: Arc<std::sync::Mutex<Option<String>>>,
    cookies: String,
    host_strategy: HostStrategy,
    global_limiter: Arc<rate_limiter::RateLimiter>,
) {
    let start_range = chunk_info.start + chunk_info.downloaded.load(Ordering::SeqCst);

    // Read initial end boundary under lock
    let end_range = { *chunk_info.end.lock().await };

    if start_range >= end_range {
        chunk_info.completed.store(true, Ordering::SeqCst);
        return;
    }

    // Build request headers via unified header builder
    let headers: HeaderMap = headers::build_chunk_headers(
        &url, start_range, end_range, &url, &cookies, &host_strategy,
    );
    let mut req = client.get(&url);
    for (k, v) in headers.iter() {
        req = req.header(k, v);
    }

    let response = {
        let req_clone = req.try_clone().expect("request must be cloneable");
        match retry_operation(
            || {
                let r = req_clone.try_clone().expect("request must be cloneable");
                async move {
                    match r.send().await {
                        Ok(resp) => {
                            let status = resp.status().as_u16();
                            if status == 429 {
                                Err(RetryableError::RateLimited)
                            } else if status >= 500 {
                                Err(RetryableError::ServerError(status))
                            } else if status == 200 {
                                // Range not supported — signal to caller
                                Ok(resp)
                            } else if status == 206 {
                                Ok(resp)
                            } else {
                                Err(RetryableError::Other(format!("HTTP {}", status)))
                            }
                        }
                        Err(e) => Err(RetryableError::from(e)),
                    }
                }
            },
            is_paused.clone(),
        )
        .await
        {
            Ok(r) => r,
            Err(e) => {
                if is_paused.load(Ordering::Relaxed) {
                    // Paused/cancelled while waiting for the request — stop silently.
                    return;
                }
                log::error!("Chunk {} failed: {:?}", chunk_info.index, e);
                chunk_info.failed.store(true, Ordering::SeqCst);
                let mut slot = error_slot.lock().unwrap();
                if slot.is_none() {
                    *slot = Some(format!("{:?}", e));
                }
                return;
            }
        }
    };

    if is_paused.load(Ordering::Relaxed) {
        return;
    }

    let status = response.status();
    if status.as_u16() == 200 {
        log::warn!("[Chunk {}] Range not supported (server returned 200)", chunk_info.index);
        chunk_info.range_not_supported.store(true, Ordering::SeqCst);
        chunk_info.completed.store(true, Ordering::SeqCst);
        return;
    }

    let total_chunk_bytes = end_range - start_range;
    log::info!("[Chunk {}] Started (bytes {}-{}, {:.1}MB){}{}",
        chunk_info.index, start_range, end_range,
        total_chunk_bytes as f64 / 1_048_576.0,
        if !cookies.is_empty() { " [cookies]" } else { "" },
        if !host_strategy.proxies.is_empty() { " [proxy]" } else { "" },
    );

    let mut stream = response.bytes_stream();

    while let Some(chunk) = stream.next().await {
        // --- Pause check ---
        if is_paused.load(Ordering::Relaxed) {
            return;
        }

        let data = match chunk {
            Ok(c) => c,
            Err(e) => {
                log::error!("Chunk {} stream error: {}", chunk_info.index, e);
                chunk_info.failed.store(true, Ordering::SeqCst);
                let mut slot = error_slot.lock().unwrap();
                if slot.is_none() {
                    *slot = Some(format!("Stream read failed: {}", e));
                }
                return;
            }
        };

        let len = data.len() as u64;

        // --- Work-stealing boundary check ---
        let current_offset = chunk_info.start + chunk_info.downloaded.load(Ordering::SeqCst);
        let allowed_end = *chunk_info.end.lock().await;

        if current_offset + len > allowed_end {
            // Our range was shrunk by work-stealing monitor — truncate to new boundary
            let safe_len = (allowed_end.saturating_sub(current_offset)) as usize;
            if safe_len == 0 {
                chunk_info.completed.store(true, Ordering::SeqCst);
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
                chunk_info.failed.store(true, Ordering::SeqCst);
                return;
            }

            let actual_len = safe_len as u64;
            chunk_info.downloaded.fetch_add(actual_len, Ordering::SeqCst);
            total_downloaded.fetch_add(actual_len, Ordering::Relaxed);
            chunk_progress.store(chunk_info.downloaded.load(Ordering::SeqCst), Ordering::Relaxed);

            log::info!(
                "Chunk {} boundary shrunk, exiting (wrote {} stolen bytes)",
                chunk_info.index,
                actual_len
            );
            chunk_info.completed.store(true, Ordering::SeqCst);
            return;
        }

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
            chunk_info.failed.store(true, Ordering::SeqCst);
            return;
        }

        chunk_info.downloaded.fetch_add(len, Ordering::SeqCst);
        total_downloaded.fetch_add(len, Ordering::Relaxed);
        chunk_progress.store(chunk_info.downloaded.load(Ordering::SeqCst), Ordering::Relaxed);

        // --- Speed limiting via global rate limiter ---
        if global_limiter.is_active().await {
            global_limiter.consume(len).await;
        }
    }

    let end_at_finish = *chunk_info.end.lock().await;
    let current_pos = chunk_info.start + chunk_info.downloaded.load(Ordering::SeqCst);
    let got = current_pos - chunk_info.start;
    let expected = end_at_finish - chunk_info.start;

    if current_pos >= end_at_finish {
        chunk_info.completed.store(true, Ordering::SeqCst);
        let pct = if expected > 0 { (got as f64 / expected as f64) * 100.0 } else { 100.0 };
        log::info!("[Chunk {}] Complete ({:.1}MB, {:.0}%)", chunk_info.index, got as f64 / 1_048_576.0, pct);
    } else {
        log::warn!("[Chunk {}] Stream truncated: got {:.1}MB of {:.1}MB ({:.0}%)",
            chunk_info.index, got as f64 / 1_048_576.0, expected as f64 / 1_048_576.0,
            if expected > 0 { (got as f64 / expected as f64) * 100.0 } else { 0.0 });
        chunk_info.failed.store(true, Ordering::SeqCst);
    }
}
