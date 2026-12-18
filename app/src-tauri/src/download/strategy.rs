//! Per-host download behavior strategies.
//! Centralizes timeouts, chunk counts, compression, and CDN-specific tuning.

use std::collections::HashMap;

/// Proxy configuration for multi-IP downloads.
#[derive(Debug, Clone)]
#[allow(dead_code)]
pub struct ProxyConfig {
    pub enabled: bool,
    pub proxy_type: String, // "http", "https", "socks5"
    pub host: String,
    pub port: u16,
    pub username: Option<String>,
    pub password: Option<String>,
}

impl Default for ProxyConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            proxy_type: "http".into(),
            host: "127.0.0.1".into(),
            port: 8080,
            username: None,
            password: None,
        }
    }
}

/// Per-host download behavior specification.
#[derive(Debug, Clone)]
#[allow(dead_code)]
pub struct HostStrategy {
    /// Maximum parallel chunks for this host
    pub max_chunks: usize,
    /// Whether the host is known to support HTTP Range requests
    pub supports_ranges: Option<bool>, // None = auto-detect
    /// Use Accept-Encoding: gzip/deflate/br
    pub use_compression: bool,
    /// Use Connection: keep-alive
    pub use_keepalive: bool,
    /// Connect timeout in seconds
    pub connect_timeout_secs: u64,
    /// Read timeout in seconds
    pub read_timeout_secs: u64,
    /// Enable the work-stealing monitor
    pub work_steal_enabled: bool,
    /// Minimum remaining bytes before work-stealing splits a chunk
    pub work_steal_threshold: u64,
    /// Stagger delay between chunk starts in milliseconds
    pub stagger_delay_ms: u64,
    /// Seconds without progress before a chunk is considered stalled
    pub stall_timeout_secs: u64,
    /// Max consecutive stalls before giving up on a chunk
    pub max_stall_retries: u8,
    /// Custom User-Agent (None = use built-in default)
    pub user_agent: Option<String>,
    /// Extra HTTP headers to include
    pub extra_headers: HashMap<String, String>,
    /// Whether to forward browser cookies
    pub send_cookies: bool,
    /// Force HTTP/1.1 (some servers break on HTTP/2 with Range)
    pub http1_only: bool,
    /// Max redirects to follow
    pub max_redirects: usize,
    /// Proxy for multi-IP connection rotation
    pub proxies: Vec<ProxyConfig>,
}

impl HostStrategy {
    /// Merge global proxy config strings into this strategy.
    /// Parses "type://host:port" format (e.g. "http://127.0.0.1:8080").
    pub fn with_proxies(mut self, proxies: &[String]) -> Self {
        for entry in proxies {
            if let Some(rest) = entry.strip_prefix("http://")
                .or_else(|| entry.strip_prefix("https://"))
                .or_else(|| entry.strip_prefix("socks5://"))
            {
                if let Some((host, port_str)) = rest.rsplit_once(':') {
                    if let Ok(port) = port_str.parse::<u16>() {
                        let proxy_type = if entry.starts_with("socks5") { "socks5".into() }
                            else if entry.starts_with("https") { "https".into() }
                            else { "http".into() };
                        self.proxies.push(ProxyConfig {
                            enabled: true,
                            proxy_type,
                            host: host.to_string(),
                            port,
                            username: None,
                            password: None,
                        });
                    }
                }
            }
        }
        self
    }
}
impl Default for HostStrategy {
    fn default() -> Self {
        Self {
            max_chunks: 16,
            supports_ranges: None,
            use_compression: false,
            use_keepalive: true,
            connect_timeout_secs: 30,
            read_timeout_secs: 60,
            work_steal_enabled: true,
            work_steal_threshold: 20 * 1024 * 1024, // 20MB
            stagger_delay_ms: 300,
            stall_timeout_secs: 180,
            max_stall_retries: 3,
            user_agent: None,
            extra_headers: HashMap::new(),
            send_cookies: true,
            http1_only: true,
            max_redirects: 10,
            proxies: Vec::new(),
        }
    }
}

/// Registry of host-specific strategies, ordered by specificity.
#[derive(Debug, Clone)]
pub struct StrategyRegistry {
    strategies: Vec<(String, HostStrategy)>,
}

impl Default for StrategyRegistry {
    fn default() -> Self {
        Self::builtin()
    }
}

impl StrategyRegistry {
    /// Create the built-in strategy set covering common CDNs and file hosts.
    pub fn builtin() -> Self {
        let mut registry = Self { strategies: Vec::new() };

        // GitHub Releases — known Range-capable, moderate parallelism
        registry.add("github.com", HostStrategy {
            max_chunks: 8,
            use_compression: false,
            work_steal_threshold: 10 * 1024 * 1024,
            stagger_delay_ms: 200,
            ..Default::default()
        });

        // Google Drive — fewer chunks, longer timeouts
        registry.add("drive.google.com", HostStrategy {
            max_chunks: 4,
            connect_timeout_secs: 45,
            read_timeout_secs: 120,
            work_steal_threshold: 15 * 1024 * 1024,
            stagger_delay_ms: 500,
            ..Default::default()
        });
        registry.add("drive.usercontent.google.com", HostStrategy {
            max_chunks: 8,
            use_compression: true,
            connect_timeout_secs: 30,
            read_timeout_secs: 90,
            ..Default::default()
        });

        // MediaFire — single chunk recommended (rate-limits aggressively)
        registry.add("mediafire.com", HostStrategy {
            max_chunks: 1,
            use_compression: false,
            supports_ranges: Some(false),
            work_steal_enabled: false,
            stagger_delay_ms: 1000,
            send_cookies: true,
            ..Default::default()
        });

        // Dropbox — CDN-backed, Range-capable
        registry.add("dropbox.com", HostStrategy {
            max_chunks: 4,
            use_compression: false,
            work_steal_threshold: 10 * 1024 * 1024,
            ..Default::default()
        });
        registry.add("dl.dropboxusercontent.com", HostStrategy {
            max_chunks: 8,
            use_compression: true,
            ..Default::default()
        });

        // Cloudflare CDN — handles many chunks, compression safe
        registry.add("cloudflare", HostStrategy {
            max_chunks: 16,
            use_compression: true,
            work_steal_threshold: 25 * 1024 * 1024,
            stagger_delay_ms: 200,
            ..Default::default()
        });

        // CDN77 / DataCamp
        registry.add("cdn77", HostStrategy {
            max_chunks: 12,
            use_compression: false,
            stagger_delay_ms: 250,
            ..Default::default()
        });

        // Mega.nz / mega.co.nz
        registry.add("mega.nz", HostStrategy {
            max_chunks: 4,
            connect_timeout_secs: 60,
            read_timeout_secs: 120,
            http1_only: false,
            ..Default::default()
        });
        registry.add("mega.co.nz", HostStrategy {
            max_chunks: 4,
            connect_timeout_secs: 60,
            read_timeout_secs: 120,
            http1_only: false,
            ..Default::default()
        });

        // 1fichier — rate-limits hard
        registry.add("1fichier.com", HostStrategy {
            max_chunks: 1,
            supports_ranges: Some(true),
            work_steal_enabled: false,
            stagger_delay_ms: 2000,
            ..Default::default()
        });

        // pixeldrain
        registry.add("pixeldrain.com", HostStrategy {
            max_chunks: 4,
            use_compression: false,
            ..Default::default()
        });

        // Gofile CDN servers — aggressive rate limiting, use few chunks
        registry.add("gofile.io", HostStrategy {
            max_chunks: 2,
            send_cookies: true,
            stagger_delay_ms: 1500,
            work_steal_enabled: false,
            use_compression: false,
            ..Default::default()
        });

        // Generic CDN patterns (catch subdomains)
        registry.add("cdn", HostStrategy {
            max_chunks: 8,
            use_compression: true,
            stagger_delay_ms: 200,
            ..Default::default()
        });

        // Catch-all default — last match
        registry.add("*", HostStrategy::default());

        registry
    }

    pub fn add(&mut self, host_pattern: &str, strategy: HostStrategy) {
        // Insert before the catch-all if present
        let pos = self.strategies.iter().position(|(p, _)| p == "*");
        match pos {
            Some(idx) => self.strategies.insert(idx, (host_pattern.to_string(), strategy)),
            None => self.strategies.push((host_pattern.to_string(), strategy)),
        }
    }

    /// Get the best-matching strategy for a hostname.
    pub fn get(&self, host: &str) -> &HostStrategy {
        // Match most specific first, then fall back to patterns
        for (pattern, strategy) in &self.strategies {
            if host_matches(host, pattern) {
                return strategy;
            }
        }
        // Should never happen due to "*" catch-all
        &self.strategies.last().unwrap().1
    }

    /// Convenience: extract host from URL and get strategy.
    pub fn get_from_url(&self, url: &str) -> HostStrategy {
        let host = url
            .split("://").nth(1)
            .and_then(|s| s.split('/').next())
            .unwrap_or("*");
        self.get(host).clone()
    }
}

/// Match a hostname against a pattern.
fn host_matches(host: &str, pattern: &str) -> bool {
    let host = host.to_lowercase();
    let pattern = pattern.to_lowercase();

    if pattern == "*" { return true; }
    if host == pattern { return true; }
    // Partial match for service names (e.g., "cloudflare" matches "cdn.cloudflare.com")
    if !pattern.contains('.') && host.contains(&pattern) { return true; }
    // Wildcard prefix: "*.domain" matches "sub.domain"
    if let Some(rest) = pattern.strip_prefix("*.") {
        if host.ends_with(rest) { return true; }
    }
    // Subdomain match: "mediafire.com" matches "download1072.mediafire.com"
    if pattern.contains('.') && host.ends_with(&format!(".{}", pattern)) {
        return true;
    }

    false
}
