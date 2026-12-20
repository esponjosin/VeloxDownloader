//! Deep URL probe: validates content, detects anti-bot pages, extracts metadata for resume.
//! Replaces the superficial check_url in main.rs with structured validation.

use reqwest::Client;
use reqwest::header::{
    ACCEPT, ACCEPT_LANGUAGE, CONNECTION, CONTENT_DISPOSITION, CONTENT_LENGTH,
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
    /// Response Content-Disposition header value (may contain the real filename)
    pub content_disposition: Option<String>,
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
            content_disposition: None,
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
        result.content_disposition.as_deref(),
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
    if let Some(v) = headers.get(CONTENT_DISPOSITION).and_then(|v| v.to_str().ok()) {
        result.content_disposition = Some(v.to_string());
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

/// Extract the best filename for a download.
///
/// Priority:
/// 1. `Content-Disposition` header (`filename=` or `filename*=`, RFC 5987) —
///    this is the real filename the server wants to send (e.g. GitHub release
///    assets redirect to a signed URL whose path is a UUID but whose
///    Content-Disposition carries the original file name).
/// 2. URL path last segment (must contain a dot to look like a real filename).
/// 3. Fallback: extension guessed from Content-Type.
fn extract_filename(
    content_type: &str,
    content_disposition: Option<&str>,
    url: &str,
) -> Option<String> {
    // 1. Content-Disposition header — most reliable source of the true filename.
    if let Some(cd) = content_disposition {
        if let Some(name) = parse_content_disposition_filename(cd) {
            let trimmed = name.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }

    // 2. URL path first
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

/// Parse a filename from a `Content-Disposition` header value.
///
/// Handles both `filename="..."` / `filename=...` and the RFC 5987
/// `filename*=UTF-8''encoded-value` form.
fn parse_content_disposition_filename(cd: &str) -> Option<String> {
    // RFC 5987 extended filename takes precedence
    if let Some(cap) = cd
        .split(';')
        .find_map(|part| {
            let part = part.trim();
            if part.to_lowercase().starts_with("filename*=") {
                let value = part["filename*=".len()..].trim();
                // value looks like: UTF-8''%76%65%6C%6F%78... or UTF-8''name.tar.zst
                let mut chars = value.splitn(2, "''");
                let _charset = chars.next().unwrap_or("");
                let encoded = chars.next().unwrap_or(value);
                return Some(url_decode(encoded));
            }
            None
        })
    {
        return Some(cap);
    }

    // Regular filename= (possibly quoted)
    for part in cd.split(';') {
        let part = part.trim();
        let lower = part.to_lowercase();
        if lower.starts_with("filename=") {
            let mut value = part["filename=".len()..].trim();
            // Strip surrounding quotes
            if value.starts_with('"') && value.ends_with('"') && value.len() >= 2 {
                value = &value[1..value.len() - 1];
            }
            if !value.is_empty() {
                return Some(value.to_string());
            }
        }
    }

    None
}

/// Percent-decode a RFC 5987 / URL-encoded string.
fn url_decode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = &bytes[i + 1..i + 3];
            if let Ok(b) = u8::from_str_radix(std::str::from_utf8(hex).unwrap_or("00"), 16) {
                out.push(b as char);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i] as char);
        i += 1;
    }
    out
}

/// Default realistic User-Agent string.
const DEFAULT_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_content_disposition_quoted_filename() {
        let cd = r#"attachment; filename="velox-downloader-0.3.0-windows-x64.tar.zst""#;
        assert_eq!(
            parse_content_disposition_filename(cd),
            Some("velox-downloader-0.3.0-windows-x64.tar.zst".to_string())
        );
    }

    #[test]
    fn test_parse_content_disposition_unquoted_filename() {
        let cd = "attachment; filename=file.txt";
        assert_eq!(
            parse_content_disposition_filename(cd),
            Some("file.txt".to_string())
        );
    }

    #[test]
    fn test_parse_content_disposition_rfc5987() {
        let cd = r#"attachment; filename*=UTF-8''velox-downloader-0.3.0-windows-x64.tar.zst"#;
        assert_eq!(
            parse_content_disposition_filename(cd),
            Some("velox-downloader-0.3.0-windows-x64.tar.zst".to_string())
        );
    }

    #[test]
    fn test_parse_content_disposition_rfc5987_encoded() {
        // %20 = space
        let cd = r#"attachment; filename*=UTF-8''My%20File%20Name.pdf"#;
        assert_eq!(
            parse_content_disposition_filename(cd),
            Some("My File Name.pdf".to_string())
        );
    }

    #[test]
    fn test_parse_content_disposition_no_filename() {
        let cd = "inline";
        assert_eq!(parse_content_disposition_filename(cd), None);
    }

    #[test]
    fn test_parse_content_disposition_empty_filename() {
        let cd = r#"attachment; filename="""#;
        assert_eq!(parse_content_disposition_filename(cd), None);
    }

    #[test]
    fn test_extract_filename_prefers_content_disposition() {
        let url = "https://release-assets.githubusercontent.com/1502493208/5c5522a3-7a4e-4568-a629-410983e62781?sp=r&sv=2018-11-09";
        let cd = r#"attachment; filename="velox-downloader-0.3.0-windows-x64.tar.zst""#;
        let result = extract_filename("application/octet-stream", Some(cd), url);
        assert_eq!(
            result,
            Some("velox-downloader-0.3.0-windows-x64.tar.zst".to_string())
        );
    }

    #[test]
    fn test_extract_filename_falls_back_to_url_path() {
        let url = "https://example.com/files/report.pdf";
        let result = extract_filename("application/pdf", None, url);
        assert_eq!(result, Some("report.pdf".to_string()));
    }

    #[test]
    fn test_extract_filename_uuid_url_no_dot_uses_content_type() {
        let url = "https://example.com/download/5c5522a3-7a4e-4568-a629-410983e62781";
        let result = extract_filename("application/octet-stream", None, url);
        // URL path has no dot → content-type fallback → download.exe
        assert_eq!(result, Some("download.exe".to_string()));
    }

    #[test]
    fn test_url_decode_percent_encoded() {
        assert_eq!(url_decode("Hello%20World"), "Hello World");
        assert_eq!(url_decode("%76%65%6C%6F%78"), "velox");
        assert_eq!(url_decode("plain"), "plain");
    }
}
