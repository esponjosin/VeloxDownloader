//! URL resolver for file-hosting services.
//! Converts landing-page URLs (gofile.io/d/XYZ) into direct download links.
//! Extensible with new resolver functions for additional hosts.

use serde::Deserialize;
use reqwest::Client;

/// Result from resolving a landing-page URL into a direct download.
#[derive(Debug, Clone)]
pub struct ResolvedUrl {
    pub direct_url: String,
    pub filename: Option<String>,
    pub size: Option<u64>,
}

/// Known host patterns that need URL resolution before download.
type ResolverFn = fn(&str, &Client) -> futures_util::future::BoxFuture<'static, Option<ResolvedUrl>>;

const HOST_RESOLVERS: &[(&str, ResolverFn)] = &[
    ("gofile.io", resolve_gofile),
    ("dropbox.com", resolve_dropbox),
    ("drive.google.com", resolve_google_drive),
    ("pixeldrain.com", resolve_pixeldrain),
    ("mediafire.com", resolve_mediafire),
    ("1fichier.com", resolve_1fichier),
];

/// Check if a URL needs resolution and resolve it.
/// Only resolves landing pages (e.g., gofile.io/d/ID), not direct CDN links.
pub async fn resolve_url(url: &str, client: &Client) -> Option<ResolvedUrl> {
    let host = extract_host(url)?;

    // Skip resolution for CDN/storage subdomains — these are already direct links
    let host_lower = host.to_lowercase();
    if host_lower.starts_with("store") || host_lower.starts_with("cdn")
        || host_lower.starts_with("dl") || host_lower.starts_with("srv")
    {
        return None;
    }

    for (pattern, resolver) in HOST_RESOLVERS {
        if host_lower.contains(pattern) {
            log::info!("[RESOLVER] Resolving {} via {} resolver", url, pattern);
            return resolver(url, client).await;
        }
    }
    None
}

fn extract_host(url: &str) -> Option<String> {
    url.split("://").nth(1)?.split('/').next().map(|s| s.to_lowercase())
}

// ── gofile.io resolver ──────────────────────────────────────────

#[derive(Debug, Deserialize)]
struct GofileAccount {
    token: String,
}

#[derive(Debug, Deserialize)]
struct GofileAccountResponse {
    status: String,
    data: GofileAccount,
}

#[derive(Debug, Deserialize)]
struct GofileFileInfo {
    name: String,
    size: Option<u64>,
    link: String,
}

#[derive(Debug, Deserialize)]
struct GofileContentData {
    #[serde(default)]
    _name: Option<String>,
    #[serde(default)]
    _size: Option<u64>,
    #[serde(default)]
    children: std::collections::HashMap<String, GofileFileInfo>,
}

#[derive(Debug, Deserialize)]
struct GofileContentResponse {
    status: String,
    data: GofileContentData,
}

fn resolve_gofile(
    url: &str,
    client: &Client,
) -> futures_util::future::BoxFuture<'static, Option<ResolvedUrl>> {
    let url = url.to_string();
    let client = client.clone(); // reqwest Client is Arc internally
    Box::pin(async move {
        let content_id = url.split("/d/").nth(1)?.split('/').next()?.split('?').next()?;
        if content_id.is_empty() {
            return None;
        }

        // Step 1: Create guest account to get a token
        let token = match client
            .post("https://api.gofile.io/accounts")
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .body("{}")
            .send()
            .await
        {
            Ok(resp) => {
                match resp.json::<GofileAccountResponse>().await {
                    Ok(body) if body.status == "ok" => body.data.token,
                    _ => {
                        log::warn!("[RESOLVER] gofile.io guest account creation failed");
                        return None;
                    }
                }
            }
            Err(e) => {
                log::warn!("[RESOLVER] gofile.io account request failed: {}", e);
                return None;
            }
        };

        // Step 2: Get file content with token
        let api_url = format!("https://api.gofile.io/contents/{}?token={}", content_id, token);
        let response = match client.get(&api_url).send().await {
            Ok(r) => r,
            Err(e) => {
                log::warn!("[RESOLVER] gofile.io content request failed: {}", e);
                return None;
            }
        };

        let body = match response.json::<GofileContentResponse>().await {
            Ok(b) => b,
            Err(e) => {
                log::warn!("[RESOLVER] gofile.io content parse failed: {}", e);
                return None;
            }
        };

        if body.status != "ok" {
            log::warn!("[RESOLVER] gofile.io content status: {} (may require premium)", body.status);
            return None;
        }

        // Step 3: Find the first downloadable file
        for (_file_id, file_info) in &body.data.children {
            if !file_info.link.is_empty() {
                log::info!(
                    "[RESOLVER] gofile.io resolved: {} -> {} (size: {:?})",
                    url, file_info.link, file_info.size
                );
                return Some(ResolvedUrl {
                    direct_url: file_info.link.clone(),
                    filename: Some(file_info.name.clone()),
                    size: file_info.size,
                });
            }
        }

        log::warn!("[RESOLVER] gofile.io: no downloadable files found in content");
        None
    })
}

// ── Dropbox resolver ────────────────────────────────────────
fn resolve_dropbox(
    url: &str,
    _client: &Client,
) -> futures_util::future::BoxFuture<'static, Option<ResolvedUrl>> {
    let url = url.to_string();
    Box::pin(async move {
        // Convert sharing URL to direct download: ?dl=0 → ?dl=1
        let direct = if url.contains("?dl=0") {
            url.replace("?dl=0", "?dl=1")
        } else if url.contains("dropbox.com") && !url.contains("?dl=1") {
            if url.contains('?') {
                format!("{}&dl=1", url)
            } else {
                format!("{}?dl=1", url)
            }
        } else {
            url // already direct or unknown
        };
        Some(ResolvedUrl { direct_url: direct, filename: None, size: None })
    })
}

// ── Google Drive resolver ───────────────────────────────────
fn resolve_google_drive(
    url: &str,
    _client: &Client,
) -> futures_util::future::BoxFuture<'static, Option<ResolvedUrl>> {
    let url = url.to_string();
    Box::pin(async move {
        let file_id = url.split("/d/").nth(1)
            .and_then(|s| s.split('/').next())
            .or_else(|| url.split("id=").nth(1).and_then(|s| s.split('&').next()))?;
        let direct = format!(
            "https://drive.usercontent.google.com/download?id={}&export=download&confirm=t",
            file_id
        );
        Some(ResolvedUrl { direct_url: direct, filename: None, size: None })
    })
}

// ── Pixeldrain resolver ─────────────────────────────────────
fn resolve_pixeldrain(
    url: &str,
    _client: &Client,
) -> futures_util::future::BoxFuture<'static, Option<ResolvedUrl>> {
    let url = url.to_string();
    Box::pin(async move {
        let file_id = url.split("/u/").nth(1)
            .or_else(|| url.split("/d/").nth(1))
            .and_then(|s| s.split('/').next())
            .and_then(|s| s.split('?').next())?;
        let direct = format!("https://pixeldrain.com/api/file/{}?download", file_id);
        Some(ResolvedUrl { direct_url: direct, filename: None, size: None })
    })
}

// ── MediaFire resolver ──────────────────────────────────────
fn resolve_mediafire(
    url: &str,
    _client: &Client,
) -> futures_util::future::BoxFuture<'static, Option<ResolvedUrl>> {
    let url = url.to_string();
    Box::pin(async move {
        // MediaFire /file/ID → /download/ID conversion is handled by redirect
        // Just pass through; probe will detect the real download URL
        let direct = if url.contains("/file/") {
            url.replace("/file/", "/download/")
        } else {
            url
        };
        Some(ResolvedUrl { direct_url: direct, filename: None, size: None })
    })
}

// ── 1fichier resolver ───────────────────────────────────────
fn resolve_1fichier(
    url: &str,
    _client: &Client,
) -> futures_util::future::BoxFuture<'static, Option<ResolvedUrl>> {
    let url = url.to_string();
    Box::pin(async move {
        // 1fichier sometimes blocks direct access without the right URL format
        // Pass through — the probe + cookies will handle auth
        Some(ResolvedUrl { direct_url: url, filename: None, size: None })
    })
}
