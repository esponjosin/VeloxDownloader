//! Intelligent HTTP header builder.
//! Centralizes all header construction, removing hardcoded values from chunk.rs and engine.rs.
//! Adapts headers per host strategy and download mode.

use crate::download::strategy::HostStrategy;
use reqwest::header::{
    HeaderMap, HeaderName, HeaderValue,
    ACCEPT, ACCEPT_ENCODING, ACCEPT_LANGUAGE, CONNECTION, COOKIE, RANGE, REFERER, USER_AGENT,
};

/// Default User-Agent (Chrome 136 on Windows).
pub const DEFAULT_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36";

/// Build headers for a chunk download (with Range request).
pub fn build_chunk_headers(
    _url: &str,
    range_start: u64,
    range_end: u64,
    referrer: &str,
    cookies: &str,
    strategy: &HostStrategy,
) -> HeaderMap {
    let mut headers = HeaderMap::new();

    insert(&mut headers, USER_AGENT, strategy.user_agent.as_deref().unwrap_or(DEFAULT_UA));
    headers.insert(ACCEPT, HeaderValue::from_static("*/*"));
    insert(&mut headers, ACCEPT_LANGUAGE, "en-US,en;q=0.9");

    if strategy.use_compression {
        insert(&mut headers, ACCEPT_ENCODING, "gzip, deflate, br");
    } else {
        insert(&mut headers, ACCEPT_ENCODING, "identity");
    }

    if strategy.use_keepalive {
        headers.insert(CONNECTION, HeaderValue::from_static("keep-alive"));
    }

    insert(&mut headers, REFERER, referrer);
    insert(&mut headers, RANGE, &format!("bytes={}-{}", range_start, range_end));

    if strategy.send_cookies && !cookies.is_empty() {
        insert(&mut headers, COOKIE, cookies);
    }

    for (k, v) in &strategy.extra_headers {
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(k.as_bytes()),
            HeaderValue::from_str(v),
        ) {
            headers.insert(name, val);
        }
    }

    headers
}

/// Build headers for fallback full download (no Range, or optional resume Range).
pub fn build_full_download_headers(
    _url: &str,
    referrer: &str,
    cookies: &str,
    resume_offset: u64,
    strategy: &HostStrategy,
) -> HeaderMap {
    let mut headers = HeaderMap::new();

    insert(&mut headers, USER_AGENT, strategy.user_agent.as_deref().unwrap_or(DEFAULT_UA));
    headers.insert(ACCEPT, HeaderValue::from_static("*/*"));
    insert(&mut headers, ACCEPT_LANGUAGE, "en-US,en;q=0.9");

    if strategy.use_compression {
        insert(&mut headers, ACCEPT_ENCODING, "gzip, deflate, br");
    }

    if strategy.use_keepalive {
        headers.insert(CONNECTION, HeaderValue::from_static("keep-alive"));
    }

    insert(&mut headers, REFERER, referrer);

    if resume_offset > 0 {
        insert(&mut headers, RANGE, &format!("bytes={}-", resume_offset));
    }

    if strategy.send_cookies && !cookies.is_empty() {
        insert(&mut headers, COOKIE, cookies);
    }

    for (k, v) in &strategy.extra_headers {
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(k.as_bytes()),
            HeaderValue::from_str(v),
        ) {
            headers.insert(name, val);
        }
    }

    headers
}

fn insert(headers: &mut HeaderMap, name: reqwest::header::HeaderName, value: &str) {
    if let Ok(v) = HeaderValue::from_str(value) {
        headers.insert(name, v);
    }
}
