//! Retry system with exponential backoff for VeloxDownloader V2

use serde::{Serialize, Deserialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use rand::Rng;

/// Configuration for retry behavior
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RetryConfig {
    /// Maximum number of retry attempts
    pub max_retries: usize,
    /// Initial delay in milliseconds
    pub initial_delay_ms: u64,
    /// Maximum delay in milliseconds
    pub max_delay_ms: u64,
    /// Multiplier for exponential backoff
    pub multiplier: f64,
    /// Jitter factor (0.0 to 1.0)
    pub jitter: f64,
}

impl Default for RetryConfig {
    fn default() -> Self {
        Self {
            max_retries: 3,
            initial_delay_ms: 1000,
            max_delay_ms: 30000,
            multiplier: 2.0,
            jitter: 0.1,
        }
    }
}

impl RetryConfig {
    /// For rate limiting (429): long backoff, high jitter to avoid thundering herd
    pub fn rate_limit() -> Self {
        Self { max_retries: 5, initial_delay_ms: 2000, max_delay_ms: 64_000, multiplier: 2.0, jitter: 0.3 }
    }
    /// For network errors: moderate exponential backoff
    pub fn network_error() -> Self {
        Self { max_retries: 3, initial_delay_ms: 1000, max_delay_ms: 30_000, multiplier: 2.0, jitter: 0.15 }
    }
    /// For server errors (5xx): moderate, with cap
    pub fn server_error() -> Self {
        Self { max_retries: 3, initial_delay_ms: 2000, max_delay_ms: 30_000, multiplier: 2.0, jitter: 0.15 }
    }
    /// For timeouts: faster initial, shorter total window
    pub fn timeout() -> Self {
        Self { max_retries: 4, initial_delay_ms: 500, max_delay_ms: 10_000, multiplier: 2.0, jitter: 0.1 }
    }
}

/// Select the appropriate RetryConfig for a given error type
pub fn retry_config_for(error: &RetryableError) -> RetryConfig {
    match error {
        RetryableError::RateLimited => RetryConfig::rate_limit(),
        RetryableError::NetworkError(_) => RetryConfig::network_error(),
        RetryableError::Timeout(_) => RetryConfig::timeout(),
        RetryableError::ServerError(_) => RetryConfig::server_error(),
        RetryableError::Other(_) => RetryConfig::network_error(),
    }
}

/// Calculate delay for a given attempt number
pub fn calculate_delay(attempt: usize, config: &RetryConfig) -> Duration {
    // Exponential backoff: initial_delay * (multiplier ^ attempt)
    let delay_ms = config.initial_delay_ms as f64 * config.multiplier.powi(attempt as i32);
    let delay_ms = delay_ms.min(config.max_delay_ms as f64);
    
    // Add jitter to prevent thundering herd
    let jitter_range = delay_ms * config.jitter;
    let mut rng = rand::thread_rng();
    let jitter: f64 = rng.gen_range(-jitter_range..jitter_range);
    
    let final_delay_ms = (delay_ms + jitter).max(0.0) as u64;
    
    Duration::from_millis(final_delay_ms)
}

/// Retryable error types
#[derive(Debug, Clone)]
pub enum RetryableError {
    /// Network connectivity issues
    NetworkError(String),
    /// Timeout errors
    Timeout(String),
    /// HTTP server errors (5xx)
    ServerError(u16),
    /// Rate limiting (429)
    RateLimited,
    /// Unknown/other errors
    Other(String),
}

impl RetryableError {
    pub fn is_retryable(&self) -> bool {
        match self {
            Self::NetworkError(_) => true,
            Self::Timeout(_) => true,
            Self::ServerError(code) => *code >= 500,
            Self::RateLimited => true,
            Self::Other(_) => true,
        }
    }
}

impl From<reqwest::Error> for RetryableError {
    fn from(err: reqwest::Error) -> Self {
        if err.is_timeout() {
            Self::Timeout(err.to_string())
        } else if err.is_connect() {
            Self::NetworkError(err.to_string())
        } else if let Some(status) = err.status() {
            if status.as_u16() == 429 {
                Self::RateLimited
            } else if status.as_u16() >= 500 {
                Self::ServerError(status.as_u16())
            } else {
                Self::Other(err.to_string())
            }
        } else {
            Self::NetworkError(err.to_string())
        }
    }
}

impl std::fmt::Display for RetryableError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NetworkError(s) => write!(f, "Network error: {}", s),
            Self::Timeout(s) => write!(f, "Timeout: {}", s),
            Self::ServerError(code) => write!(f, "Server error HTTP {}", code),
            Self::RateLimited => write!(f, "Rate limited (HTTP 429)"),
            Self::Other(s) => write!(f, "{}", s),
        }
    }
}

/// Execute an async operation with retry, using error-type-aware config selection.
/// The operation closure is called fresh each attempt (for request cloning).
pub async fn retry_operation<F, Fut, T>(
    mut operation: F,
    cancel: Arc<AtomicBool>,
) -> Result<T, RetryableError>
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = Result<T, RetryableError>>,
{
    let mut attempt: usize = 0;

    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err(RetryableError::Other("cancelled".into()));
        }

        match operation().await {
            Ok(result) => return Ok(result),
            Err(err) => {
                if !err.is_retryable() {
                    return Err(err);
                }

                // Select config based on this error type
                let config = retry_config_for(&err);
                if attempt >= config.max_retries {
                    log::error!("Retry exhausted after {} attempts: {:?}", attempt, err);
                    return Err(err);
                }

                let delay = calculate_delay(attempt, &config);
                log::warn!(
                    "Retry {}/{} after {:?} for {:?}",
                    attempt + 1,
                    config.max_retries,
                    delay,
                    err
                );

                // Sleep in small slices so cancellation/pause is noticed quickly
                // instead of waiting for the full exponential backoff.
                let deadline = tokio::time::Instant::now() + delay;
                loop {
                    if cancel.load(Ordering::Relaxed) {
                        return Err(RetryableError::Other("cancelled".into()));
                    }
                    let now = tokio::time::Instant::now();
                    if now >= deadline {
                        break;
                    }
                    let step = (deadline - now).min(Duration::from_millis(100));
                    tokio::time::sleep(step).await;
                }
                attempt += 1;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_delay_calculation() {
        let config = RetryConfig::default();

        let delay1 = calculate_delay(0, &config);
        assert!(delay1.as_millis() >= 900 && delay1.as_millis() <= 1100);

        let delay2 = calculate_delay(1, &config);
        assert!(delay2.as_millis() >= 1800 && delay2.as_millis() <= 2200);
    }

    #[test]
    fn test_retry_config_presets() {
        let rl = RetryConfig::rate_limit();
        assert_eq!(rl.max_retries, 5);
        assert!(rl.jitter > 0.2);

        let nw = RetryConfig::network_error();
        assert_eq!(nw.max_retries, 3);

        let to = RetryConfig::timeout();
        assert_eq!(to.initial_delay_ms, 500);
    }

    #[test]
    fn test_retry_config_for() {
        let config = retry_config_for(&RetryableError::RateLimited);
        assert_eq!(config.max_retries, 5);
        assert!(config.jitter > 0.2);

        let config = retry_config_for(&RetryableError::Timeout("test".into()));
        assert_eq!(config.initial_delay_ms, 500);
    }
}