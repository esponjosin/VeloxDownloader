use anyhow::{bail, Context, Result};
use semver::Version;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Manifest {
    pub version: String,
    #[serde(default)]
    pub pub_date: String,
    #[serde(default)]
    pub notes: String,
    pub platforms: HashMap<String, PlatformEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlatformEntry {
    pub url: String,
    pub sha256: String,
    pub size: u64,
}

pub fn platform_key() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        "windows-x86_64"
    }
    #[cfg(target_os = "linux")]
    {
        "linux-x86_64"
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        "unsupported"
    }
}

pub fn asset_suffix() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows-x64"
    } else {
        "linux-x64"
    }
}

impl Manifest {
    /// Parse a manifest only AFTER its signature has been verified.
    pub fn parse_verified(bytes: &[u8]) -> Result<Self> {
        let manifest: Manifest =
            serde_json::from_slice(bytes).context("Invalid manifest JSON")?;
        manifest.validate()?;
        Ok(manifest)
    }

    pub fn validate(&self) -> Result<()> {
        if Version::parse(&self.version).is_err() {
            bail!("Manifest version is not valid semver: {}", self.version);
        }
        if self.platforms.is_empty() {
            bail!("Manifest has no platform entries");
        }
        for (platform, entry) in &self.platforms {
            if !is_valid_sha256(&entry.sha256) {
                bail!("Invalid sha256 for platform {platform}");
            }
            if !is_allowed_download_url(&entry.url) {
                bail!("Manifest URL for platform {platform} must use HTTPS");
            }
        }
        Ok(())
    }

    pub fn platform_entry(&self) -> Result<&PlatformEntry> {
        let key = platform_key();
        self.platforms
            .get(key)
            .with_context(|| format!("Manifest has no entry for {key}"))
    }

    pub fn version(&self) -> Result<Version> {
        Version::parse(&self.version).context("Invalid manifest version")
    }

    pub fn is_newer_than(&self, current: &str) -> bool {
        match (Version::parse(&self.version), Version::parse(current.trim_start_matches('v'))) {
            (Ok(latest), Ok(current)) => latest > current,
            _ => false,
        }
    }

    pub fn is_older_than(&self, current: &str) -> bool {
        match (Version::parse(&self.version), Version::parse(current.trim_start_matches('v'))) {
            (Ok(latest), Ok(current)) => latest < current,
            _ => false,
        }
    }
}

pub fn is_valid_sha256(hash: &str) -> bool {
    hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit())
}

pub fn is_allowed_download_url(url: &str) -> bool {
    if url.starts_with("https://") {
        return true;
    }
    #[cfg(debug_assertions)]
    if url.starts_with("http://127.0.0.1")
        || url.starts_with("http://localhost")
        || url.starts_with("http://[::1]")
    {
        return true;
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    fn valid_manifest(version: &str) -> Manifest {
        let mut platforms = HashMap::new();
        platforms.insert(
            "windows-x86_64".to_string(),
            PlatformEntry {
                url: "https://github.com/esponjosin/VeloxDownloader/releases/download/v1/a.tar.zst".to_string(),
                sha256: "a".repeat(64),
                size: 10,
            },
        );
        platforms.insert(
            "linux-x86_64".to_string(),
            PlatformEntry {
                url: "https://github.com/esponjosin/VeloxDownloader/releases/download/v1/b.tar.zst".to_string(),
                sha256: "b".repeat(64),
                size: 10,
            },
        );
        Manifest {
            version: version.to_string(),
            pub_date: "2026-12-20T15:00:00Z".to_string(),
            notes: "test".to_string(),
            platforms,
        }
    }

    #[test]
    fn semver_comparison_handles_prereleases() {
        let stable = valid_manifest("0.2.0");
        assert!(stable.is_newer_than("0.1.0"));
        assert!(!stable.is_newer_than("0.2.0"));
        assert!(stable.is_older_than("0.2.1"));

        let rc1 = valid_manifest("0.2.0-rc.1");
        let rc2 = valid_manifest("0.2.0-rc.2");
        assert!(rc2.is_newer_than("0.2.0-rc.1"));
        assert!(rc1.is_older_than("0.2.0"));
        assert!(stable.is_newer_than("0.2.0-rc.2"));
        assert!(!rc1.is_newer_than("0.2.0"));
    }

    #[test]
    fn parses_valid_and_rejects_invalid_manifest() {
        let json = serde_json::to_vec(&valid_manifest("0.2.0")).unwrap();
        let parsed = Manifest::parse_verified(&json).unwrap();
        assert_eq!(parsed.version, "0.2.0");

        assert!(Manifest::parse_verified(b"not json").is_err());

        let mut bad_hash = valid_manifest("0.2.0");
        bad_hash.platforms.get_mut("windows-x86_64").unwrap().sha256 = "xyz".to_string();
        assert!(bad_hash.validate().is_err());

        let mut bad_url = valid_manifest("0.2.0");
        bad_url.platforms.get_mut("windows-x86_64").unwrap().url = "http://insecure.example/a".to_string();
        assert!(bad_url.validate().is_err());

        let mut bad_version = valid_manifest("not-a-version");
        bad_version.platforms.get_mut("windows-x86_64").unwrap().sha256 = "c".repeat(64);
        assert!(bad_version.validate().is_err());
    }
}
