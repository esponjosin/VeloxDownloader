use anyhow::{anyhow, bail, Context, Result};
use futures_util::StreamExt;
use reqwest::Client;
use sha2::{Digest, Sha256};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tokio::fs::File;
use tokio::io::{AsyncWriteExt, BufWriter};

const USER_AGENT: &str = "VeloxSetup";

pub fn http_client(timeout: Option<Duration>) -> Result<Client> {
    let mut builder = Client::builder()
        .user_agent(USER_AGENT)
        .connect_timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::limited(10));
    if let Some(timeout) = timeout {
        builder = builder.timeout(timeout);
    }
    builder.build().context("Cannot build HTTP client")
}

/// Fetch a small resource (manifest or signature) with a timeout.
pub async fn fetch_bytes(url: &str, timeout: Duration) -> Result<Vec<u8>> {
    ensure_url_allowed(url)?;
    let client = http_client(Some(timeout))?;
    let response = client
        .get(url)
        .send()
        .await
        .with_context(|| format!("Network error requesting {url}"))?;
    if !response.status().is_success() {
        bail!("Server returned {} for {url}", response.status());
    }
    let bytes = response
        .bytes()
        .await
        .with_context(|| format!("Error reading response from {url}"))?;
    if bytes.len() > 4 * 1024 * 1024 {
        bail!("Response from {url} is unexpectedly large");
    }
    Ok(bytes.to_vec())
}

pub async fn fetch_text(url: &str, timeout: Duration) -> Result<String> {
    let bytes = fetch_bytes(url, timeout).await?;
    String::from_utf8(bytes).context("Response is not valid UTF-8")
}

pub struct DownloadOutcome {
    pub bytes: u64,
    pub sha256: String,
}

/// Stream `url` to `dest` while hashing with SHA256 and reporting progress.
pub async fn download_to_file<F>(
    url: &str,
    dest: &Path,
    cancel: &AtomicBool,
    mut on_progress: F,
) -> Result<DownloadOutcome>
where
    F: FnMut(u64, Option<u64>),
{
    ensure_url_allowed(url)?;
    let client = http_client(None)?;
    let response = client
        .get(url)
        .send()
        .await
        .with_context(|| format!("Network error downloading {url}"))?;
    if !response.status().is_success() {
        bail!("Server returned {} downloading {url}", response.status());
    }
    let total = response.content_length();

    if let Some(parent) = dest.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    let file = File::create(dest).await?;
    let mut writer = BufWriter::with_capacity(256 * 1024, file);
    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    let mut stream = response.bytes_stream();

    let result: Result<()> = async {
        while let Some(chunk) = stream.next().await {
            if cancel.load(Ordering::SeqCst) {
                bail!("cancelled");
            }
            let chunk = chunk.context("Error while downloading package")?;
            writer.write_all(&chunk).await.context("Error writing package")?;
            hasher.update(&chunk);
            downloaded += chunk.len() as u64;
            if last_emit.elapsed() >= Duration::from_millis(100) {
                last_emit = Instant::now();
                on_progress(downloaded, total);
            }
        }
        writer.flush().await.context("Error flushing package")?;
        Ok(())
    }
    .await;

    if let Err(error) = result {
        drop(writer);
        let _ = tokio::fs::remove_file(dest).await;
        return Err(error);
    }
    on_progress(downloaded, total.or(Some(downloaded)));

    Ok(DownloadOutcome {
        bytes: downloaded,
        sha256: hex::encode(hasher.finalize()),
    })
}

fn ensure_url_allowed(url: &str) -> Result<()> {
    if url.starts_with("https://") {
        return Ok(());
    }
    #[cfg(debug_assertions)]
    if url.starts_with("http://127.0.0.1")
        || url.starts_with("http://localhost")
        || url.starts_with("http://[::1]")
    {
        return Ok(());
    }
    Err(anyhow!("Refusing non-HTTPS URL: {url}"))
}
