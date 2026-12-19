//! Deep URL probe: validates content, detects anti-bot pages, extracts metadata for resume.
//! Replaces the superficial check_url in main.rs with structured validation.

use reqwest::Client;
use reqwest::header::{
    ACCEPT, ACCEPT_LANGUAGE, CONNECTION, CONTENT_LENGTH,
    CONTENT_RANGE, CONTENT_TYPE, ETAG, LAST_MODIFIED, RANGE, REFERER, SERVER,
    SET_COOKIE, USER_AGENT,
};
use serde::{Deserialize, Serialize};

/// Result from probing a URL before download starts.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProbeResult {
    /// Final URL after redirect chain
    pub url: String,
    /// Extracted filename (Content-Disposition or URL path)
    pub filename: Option<String>,
    /// Total file size in bytes (0 if unknown)
    pub size: u64,
    /// Server supports HTTP Range requests (returned 206)
    pub accepts_ranges: bool,
    /// Response Content-Type header value
    pub content_type: String,
    /// Response body is text/html (likely a web page, not a file)
    pub is_html: bool,
    /// Heuristic match: Cloudflare challenge / captcha / anti-bot page
    pub is_anti_bot: bool,
    /// Server header value
    pub server: String,
    /// ETag for resume validation
    pub etag: Option<String>,
    /// Last-Modified for resume validation
    pub last_modified: Option<String>,
    /// Adaptive chunk count recommendation
    pub suggested_chunks: usize,
    /// Server tolerates compression with Range requests
    pub supports_compression: bool,
    /// Set-Cookie headers from the response
    pub cookies_from_response: Vec<(String, String)>,
}

impl Default for ProbeResult {
    fn default() -> Self {
        Self {
            url: String::new(),
            filename: None,
            size: 0,
            accepts_ranges: false,
            content_type: String::new(),
            is_html: false,
            is_anti_bot: false,
            server: String::new(),
            etag: None,
            last_modified: None,
            suggested_chunks: 4,
            supports_compression: false,
            cookies_from_response: Vec::new(),
        }
    }
}

/// Public entry point: probe a URL and return structured results.
pub async fn probe_url(url: &str, referrer: &str) -> Result<ProbeResult, String> {
    probe_url_with_cookies(url, referrer, "").await
}

/// Probe with cookies (for CDN/auth-protected URLs).
pub async fn probe_url_with_cookies(url: &str, referrer: &str, cookies: &str) -> Result<ProbeResult, String> {
    let client = Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::limited(10))
        .build()
        .map_err(|e| e.to_string())?;
    probe_url_with_client(url, &client, referrer, cookies).await
}

/// Probe with a pre-configured client and cookies.
pub async fn probe_url_with_client(
    url: &str,
    client: &Client,
    referrer: &str,
    cookies: &str,
) -> Result<ProbeResult, String> {
    let mut result = ProbeResult::default();

    // Phase 1: HEAD request (lightweight, no body)
    let mut head_req = client
        .head(url)
        .header(USER_AGENT, DEFAULT_UA)
        .header(ACCEPT, "*/*")
        .header(ACCEPT_LANGUAGE, "en-US,en;q=0.9")
        .header(CONNECTION, "keep-alive")
        .header(REFERER, referrer);
    if !cookies.is_empty() {
        head_req = head_req.header(reqwest::header::COOKIE, cookies);
    }
    let head_resp = head_req.send().await;

    let use_head = match &head_resp {
        Ok(r) => r.status().is_success() || r.status().as_u16() == 405,
        Err(_) => false,
    };

    if use_head {
        if let Ok(resp) = head_resp {
            extract_response_headers(&resp, &mut result);
            result.url = resp.url().to_string();
        }
    }

    // Phase 2: GET Range:0-8191 to probe range support and detect anti-bot
    let mut range_req = client
        .get(url)
        .header(USER_AGENT, DEFAULT_UA)
        .header(ACCEPT, "*/*")
        .header(ACCEPT_LANGUAGE, "en-US,en;q=0.9")
        .header(CONNECTION, "keep-alive")
        .header(REFERER, referrer)
        .header(RANGE, "bytes=0-8191");
    if !cookies.is_empty() {
        range_req = range_req.header(reqwest::header::COOKIE, cookies);
    }

    let mut range_resp = range_req
        .send()
        .await
        .map_err(|e| format!("Probe request failed: {}", e))?;

    let status = range_resp.status().as_u16();
    result.url = range_resp.url().to_string();
    result.accepts_ranges = status == 206;

    // Extract headers from the GET response (may be more complete than HEAD)
    extract_response_headers(&range_resp, &mut result);

    // Phase 3: Content validation
    result.is_html = result.content_type.contains("text/html");

    if result.is_html {
        // Some servers ignore the Range header and return the whole page.
        // Read only the first 16KB to detect anti-bot / challenge pages
        // without loading a potentially huge response into memory.
        const MAX_BODY_BYTES: usize = 16 * 1024;
        let mut body: Vec<u8> = Vec::with_capacity(MAX_BODY_BYTES);
        while body.len() < MAX_BODY_BYTES {
            match range_resp.chunk().await {
                Ok(Some(chunk)) => {
                    let remaining = MAX_BODY_BYTES - body.len();
                    let take = chunk.len().min(remaining);
                    body.extend_from_slice(&chunk[..take]);
                }
                _ => break,
            }
        }
        result.is_anti_bot = detect_anti_bot(&result.content_type, &body);
    }

    // Phase 4: Filename extraction
    result.filename = extract_filename(
        result.content_type.as_str(),
        &result.url,
    );

    // Phase 5: Adaptive chunk count
    result.suggested_chunks = calculate_suggested_chunks(
        result.size,
        result.accepts_ranges,
        &result.server,
    );

    // Phase 6: Compression support heuristic
    result.supports_compression = server_handles_compression(&result.server);

    if result.is_anti_bot {
        return Err(format!(
            "Anti-bot protection detected. The server returned a challenge page instead of the file. \
             Try downloading from the browser extension to forward your session cookies."
        ));
    }

    if result.is_html && !result.is_anti_bot {
        return Err(format!(
            "Server returned HTML instead of a file (Content-Type: {}). \
             The URL may be a landing page, not a direct download link.",
            result.content_type
        ));
    }

    // Expired/inaccessible detection
    if matches!(status, 401 | 403 | 404 | 410 | 451) {
        return Err(format!(
            "Link expired or inaccessible (HTTP {}). The file may have been removed.",
            status
        ));
    }

    Ok(result)
}

fn extract_response_headers(resp: &reqwest::Response, result: &mut ProbeResult) {
    let headers = resp.headers();

    if let Some(v) = headers.get(CONTENT_TYPE).and_then(|v| v.to_str().ok()) {
        result.content_type = v.to_string();
    }
    if let Some(v) = headers.get(SERVER).and_then(|v| v.to_str().ok()) {
        result.server = v.to_string();
    }
    if let Some(v) = headers.get(ETAG).and_then(|v| v.to_str().ok()) {
        result.etag = Some(v.to_string());
    }
    if let Some(v) = headers.get(LAST_MODIFIED).and_then(|v| v.to_str().ok()) {
        result.last_modified = Some(v.to_string());
    }

    // Size from Content-Range (Range response) or Content-Length
    if let Some(v) = headers.get(CONTENT_RANGE).and_then(|v| v.to_str().ok()) {
        result.size = v.split('/').nth(1).and_then(|s| s.parse().ok()).unwrap_or(0);
    }
    if result.size == 0 {
        if let Some(v) = headers.get(CONTENT_LENGTH).and_then(|v| v.to_str().ok()) {
            result.size = v.parse().unwrap_or(0);
        }
    }

    // Set-Cookie headers
    for (name, value) in headers.iter().filter_map(|(k, v)| {
        if k == SET_COOKIE { Some((k.to_string(), v.to_str().unwrap_or("").to_string())) }
        else { None }
    }) {
        result.cookies_from_response.push((name, value));
    }
}

/// Heuristic detection of anti-bot / challenge pages.
fn detect_anti_bot(content_type: &str, body: &[u8]) -> bool {
    if !content_type.contains("text/html") {
        return false;
    }
    let lower = String::from_utf8_lossy(&body[..body.len().min(8192)]).to_lowercase();

    // Cloudflare challenge
    if lower.contains("cf-challenge") || lower.contains("cf-browser-verify")
        || lower.contains("checking your browser") || lower.contains("cf-ray")
        || lower.contains("_cf_chl_opt")
    {
        return true;
    }
    // Incapsula / Imperva
    if lower.contains("incapsula") || lower.contains("_incap_")
        || lower.contains("imperva") {
        return true;
    }
    // Generic JS challenge patterns
    if lower.contains("captcha") || lower.contains("challenge-form")
        || lower.contains("cf-chl-widget") || lower.contains("ddos-guard")
    {
        return true;
    }
    // reCAPTCHA
    if lower.contains("g-recaptcha") || lower.contains("h-captcha")
        || lower.contains("hcaptcha.com")
    {
        return true;
    }

    false
}

/// Adaptive chunk count based on file size, Range support, and server type.
fn calculate_suggested_chunks(size: u64, accepts_ranges: bool, server: &str) -> usize {
    if !accepts_ranges {
        return 1; // Single-stream only
    }

    if size == 0 {
        return 4; // Unknown size: conservative
    }

    // Base calculation: 1 chunk per 8MB, capped at 32
    let base = ((size / (8 * 1024 * 1024)) as usize).max(2).min(32);

    // Server-specific adjustments
    let server_lower = server.to_lowercase();
    if server_lower.contains("cloudflare") {
        return base.min(16); // Cloudflare handles many connections but 32 is aggressive
    }
    if server_lower.contains("nginx") || server_lower.contains("apache") {
        return base; // Standard servers, use base calculation
    }
    if server_lower.contains("google") || server_lower.contains("gws") {
        return base.min(8); // Google servers prefer fewer connections
    }

    base
}

fn server_handles_compression(server: &str) -> bool {
    let s = server.to_lowercase();
    // Known-safe: these CDNs handle gzip + Range correctly
    s.contains("cloudflare") || s.contains("akamai") || s.contains("fastly")
        || s.contains("nginx") || s.contains("apache") || s.contains("caddy")
}

fn extract_filename(content_type: &str, url: &str) -> Option<String> {
    // Try URL path first
    let path_name = url
        .split('?').next()
        .and_then(|u| u.split('/').last())
        .filter(|s| !s.is_empty() && s.contains('.'));

    if let Some(name) = path_name {
        return Some(name.to_string());
    }

    // Fallback: extension from content-type
    let ext = match content_type {
        t if t.contains("application/pdf") => "pdf",
        t if t.contains("application/zip") || t.contains("application/x-zip") => "zip",
        t if t.contains("application/x-rar") || t.contains("application/vnd.rar") => "rar",
        t if t.contains("application/x-7z") => "7z",
        t if t.contains("application/x-msdownload") || t.contains("application/octet-stream") => "exe",
        t if t.contains("image/jpeg") => "jpg",
        t if t.contains("image/png") => "png",
        t if t.contains("image/gif") => "gif",
        t if t.contains("image/webp") => "webp",
        t if t.contains("video/mp4") => "mp4",
        t if t.contains("audio/mpeg") || t.contains("audio/mp3") => "mp3",
        t if t.contains("application/x-gzip") || t.contains("application/gzip") => "gz",
        t if t.contains("application/x-tar") => "tar",
        _ => "",
    };

    if !ext.is_empty() {
        Some(format!("download.{}", ext))
    } else {
        None
    }
}

/// Default realistic User-Agent string.
const DEFAULT_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36";
