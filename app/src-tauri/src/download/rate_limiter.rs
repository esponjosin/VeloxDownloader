//! Rate limiter using token bucket algorithm for VeloxDownloader V2

use tokio::sync::RwLock;
use std::time::{Duration, Instant};

/// Token bucket rate limiter
/// Allows burst traffic up to bucket capacity, then refills at token_rate
pub struct TokenBucket {
    capacity: u64,
    tokens: u64,
    refill_rate: u64, // tokens per second
    last_refill: Instant,
}

impl TokenBucket {
    pub fn new(capacity: u64, rate_bytes_per_sec: u64) -> Self {
        Self {
            capacity,
            tokens: capacity,
            refill_rate: rate_bytes_per_sec,
            last_refill: Instant::now(),
        }
    }

    /// Try to consume bytes from the bucket
    /// Returns the number of bytes actually allowed (may be less than requested)
    pub fn try_consume(&mut self, bytes: u64) -> u64 {
        self.refill();

        if self.tokens >= bytes {
            self.tokens -= bytes;
            bytes
        } else {
            let allowed = self.tokens;
            self.tokens = 0;
            allowed
        }
    }

    /// Refill tokens based on elapsed time
    fn refill(&mut self) {
        let elapsed = self.last_refill.elapsed().as_secs_f64();
        let tokens_to_add = (elapsed * self.refill_rate as f64) as u64;

        if tokens_to_add > 0 {
            self.tokens = std::cmp::min(self.capacity, self.tokens + tokens_to_add);
            self.last_refill = Instant::now();
        }
    }

    /// Update the refill rate (for dynamic speed limits)
    pub fn set_rate(&mut self, rate_bytes_per_sec: u64) {
        self.refill_rate = rate_bytes_per_sec;
    }
}

/// Thread-safe rate limiter wrapper
pub struct RateLimiter {
    bucket: RwLock<TokenBucket>,
}

impl RateLimiter {
    pub fn new(capacity: u64, rate_bytes_per_sec: u64) -> Self {
        Self {
            bucket: RwLock::new(TokenBucket::new(capacity, rate_bytes_per_sec)),
        }
    }

    /// Try to consume bytes, returns allowed amount
    pub async fn try_consume(&self, bytes: u64) -> u64 {
        let mut bucket = self.bucket.write().await;
        bucket.try_consume(bytes)
    }

    /// Wait until bytes are available
    pub async fn consume(&self, bytes: u64) {
        loop {
            let allowed = self.try_consume(bytes).await;
            if allowed >= bytes {
                return;
            }

            // Wait a bit before trying again
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }

    /// Update rate limit
    pub async fn set_rate(&self, rate_bytes_per_sec: u64) {
        let mut bucket = self.bucket.write().await;
        bucket.set_rate(rate_bytes_per_sec);
    }

    /// Check if this limiter has a non-zero rate (active limit)
    pub async fn is_active(&self) -> bool {
        self.bucket.read().await.refill_rate > 0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_token_bucket() {
        let mut bucket = TokenBucket::new(1000, 100); // 1KB capacity, 100 bytes/sec

        // Should allow up to capacity
        assert_eq!(bucket.try_consume(500), 500);
        assert_eq!(bucket.try_consume(600), 500); // Only 500 left
    }

    #[tokio::test]
    async fn test_rate_limiter() {
        let limiter = RateLimiter::new(1000, 100);

        // Should consume immediately
        let allowed = limiter.try_consume(100).await;
        assert_eq!(allowed, 100);
    }
}
