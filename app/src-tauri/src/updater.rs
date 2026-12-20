use base64::engine::general_purpose::STANDARD;
use base64::Engine as _;
use futures_util::StreamExt;
use minisign_verify::{PublicKey, Signature};
use semver::Version;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::File;
use std::io::{BufReader, Read};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::AsyncWriteExt;

const DEFAULT_MANIFEST_URL: &str =
    "https://github.com/esponjosin/VeloxDownloader/releases/latest/download/manifest.json";
/// Same minisign public key embedded in the installer.
const PUBKEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDYyNjQzNkZCNDREODA1MkEKUldRcUJkaEUrelprWWx6aWl6N2VUQVpqbzJTYTV6VytISy8rbklLeGR3M1lJZmU2ZXd2djBrZGQK";
const USER_AGENT: &str = "VeloxDownloader";
const MAX_MANIFEST_BYTES: usize = 4 * 1024 * 1024;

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

impl Manifest {
    fn version(&self) -> Option<Version> {
        Version::parse(&self.version).ok()
    }

    fn is_newer_than(&self, current: &str) -> bool {
        match (self.version(), Version::parse(current.trim_start_matches('v'))) {
            (Some(latest), Ok(current)) => latest > current,
            _ => false,
        }
    }

    fn platform_entry(&self) -> Result<&PlatformEntry, String> {
        let key = if cfg!(target_os = "windows") {
            "windows-x86_64"
        } else {
            "linux-x86_64"
        };
        self.platforms
            .get(key)
            .ok_or_else(|| format!("Manifest has no entry for {key}"))
    }

    fn validate(&self) -> Result<(), String> {
        if self.version().is_none() {
            return Err(format!("Invalid manifest version: {}", self.version));
        }
        if self.platforms.is_empty() {
            return Err("Manifest has no platform entries".to_string());
        }
        for (platform, entry) in &self.platforms {
            if !is_valid_sha256(&entry.sha256) {
                return Err(format!("Invalid sha256 for {platform}"));
            }
            if !is_allowed_download_url(&entry.url) {
                return Err(format!("Manifest URL for {platform} must use HTTPS"));
            }
        }
        Ok(())
    }
}

fn is_valid_sha256(hash: &str) -> bool {
    hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit())
}

fn is_allowed_download_url(url: &str) -> bool {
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

#[derive(Debug, Clone, Default, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum UpdateStatus {
    #[default]
    Idle,
    Checking {
        manual: bool,
    },
    UpToDate {
        version: String,
        manual: bool,
    },
    Downloading {
        version: String,
        notes: String,
        percent: u32,
    },
    Ready {
        version: String,
        notes: String,
    },
    Error {
        message: String,
        manual: bool,
    },
}

#[derive(Default)]
pub struct UpdateManager {
    status: Mutex<UpdateStatus>,
    lock: tokio::sync::Mutex<()>,
}

fn manifest_url() -> String {
    #[cfg(debug_assertions)]
    if let Ok(url) = std::env::var("VELOX_MANIFEST_URL") {
        if !url.trim().is_empty() {
            return url;
        }
    }
    DEFAULT_MANIFEST_URL.to_string()
}

fn updates_root() -> PathBuf {
    #[cfg(target_os = "linux")]
    {
        dirs::cache_dir()
            .unwrap_or_else(|| std::path::PathBuf::from("."))
            .join("velox-downloader")
            .join("updates")
    }
    #[cfg(not(target_os = "linux"))]
    {
        dirs::data_local_dir()
            .unwrap_or_else(|| std::path::PathBuf::from("."))
            .join("velox-downloader")
            .join("updates")
    }
}

fn package_filename(entry: &PlatformEntry, version: &str) -> String {
    let candidate = entry
        .url
        .split('?')
        .next()
        .unwrap_or(&entry.url)
        .rsplit('/')
        .next()
        .unwrap_or("");
    let safe = !candidate.is_empty()
        && candidate.ends_with(".tar.zst")
        && candidate
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'));
    if safe {
        candidate.to_string()
    } else if cfg!(target_os = "windows") {
        format!("velox-downloader-{version}-windows-x64.tar.zst")
    } else {
        format!("velox-downloader-{version}-linux-x64.tar.zst")
    }
}

fn decode_public_key(pubkey_b64: &str) -> Result<PublicKey, String> {
    let trimmed = pubkey_b64.trim();
    if trimmed.is_empty() || trimmed.contains("REPLACE_WITH") {
        return Err("Signing public key is not configured".to_string());
    }
    let text = match STANDARD.decode(trimmed) {
        Ok(bytes) => String::from_utf8(bytes).map_err(|_| "Public key is not UTF-8".to_string())?,
        Err(_) => trimmed.to_string(),
    };
    let key_line = text
        .lines()
        .map(str::trim)
        .find(|line| line.starts_with("RWQ") || line.starts_with("RWS"))
        .ok_or_else(|| "Public key format is invalid".to_string())?;
    PublicKey::from_base64(key_line).map_err(|e| format!("Invalid public key: {e}"))
}

fn verify_signature(data: &[u8], signature_b64: &str) -> Result<(), String> {
    let public_key = decode_public_key(PUBKEY)?;
    let raw = STANDARD
        .decode(signature_b64.trim())
        .map_err(|_| "Signature file is not valid base64".to_string())?;
    let text = String::from_utf8(raw).map_err(|_| "Signature is not UTF-8".to_string())?;
    let signature =
        Signature::decode(&text).map_err(|e| format!("Invalid signature: {e}"))?;
    public_key
        .verify(data, &signature, false)
        .map_err(|e| format!("Signature verification failed: {e}"))
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let file = File::open(path).map_err(|e| format!("Cannot open {}: {e}", path.display()))?;
    let mut reader = BufReader::new(file);
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = reader
            .read(&mut buffer)
            .map_err(|e| format!("Cannot read {}: {e}", path.display()))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hex::encode(hasher.finalize()))
}

struct FetchedManifest {
    manifest: Manifest,
    raw_json: Vec<u8>,
    raw_sig: String,
}

async fn fetch_verified_manifest() -> Result<FetchedManifest, String> {
    let url = manifest_url();
    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("Cannot build HTTP client: {e}"))?;

    let json_response = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Could not fetch update manifest: {e}"))?;
    if !json_response.status().is_success() {
        return Err(format!(
            "Update server returned {} for manifest",
            json_response.status()
        ));
    }
    let raw_json = json_response
        .bytes()
        .await
        .map_err(|e| format!("Could not read manifest: {e}"))?
        .to_vec();
    if raw_json.len() > MAX_MANIFEST_BYTES {
        return Err("Manifest is unexpectedly large".to_string());
    }

    let sig_response = client
        .get(format!("{url}.sig"))
        .send()
        .await
        .map_err(|e| format!("Could not fetch manifest signature: {e}"))?;
    if !sig_response.status().is_success() {
        return Err(format!(
            "Update server returned {} for manifest signature",
            sig_response.status()
        ));
    }
    let raw_sig = sig_response
        .text()
        .await
        .map_err(|e| format!("Could not read manifest signature: {e}"))?;

    verify_signature(&raw_json, &raw_sig)?;
    let manifest: Manifest = serde_json::from_slice(&raw_json)
        .map_err(|e| format!("Invalid manifest JSON: {e}"))?;
    manifest.validate()?;

    Ok(FetchedManifest {
        manifest,
        raw_json,
        raw_sig,
    })
}

fn status_snapshot(app: &AppHandle) -> UpdateStatus {
    app.state::<UpdateManager>()
        .status
        .lock()
        .unwrap()
        .clone()
}

fn emit_status(app: &AppHandle, status: UpdateStatus) {
    {
        let manager = app.state::<UpdateManager>();
        *manager.status.lock().unwrap() = status.clone();
    }
    let _ = app.emit("update-status", &status);
}

fn find_cached_ready(current_version: &str) -> Option<FetchedManifest> {
    let root = updates_root();
    let entries = std::fs::read_dir(&root).ok()?;
    let mut candidates: Vec<FetchedManifest> = Vec::new();
    for entry in entries.flatten() {
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        let (Ok(raw_json), Ok(raw_sig)) = (
            std::fs::read(dir.join("manifest.json")),
            std::fs::read_to_string(dir.join("manifest.json.sig")),
        ) else {
            continue;
        };
        if verify_signature(&raw_json, &raw_sig).is_err() {
            continue;
        }
        let Ok(manifest) = serde_json::from_slice::<Manifest>(&raw_json) else {
            continue;
        };
        if manifest.validate().is_err() || !manifest.is_newer_than(current_version) {
            continue;
        }
        let Ok(platform) = manifest.platform_entry() else {
            continue;
        };
        let package = dir.join(package_filename(platform, &manifest.version));
        if !package.exists() {
            continue;
        }
        match sha256_file(&package) {
            Ok(hash) if hash.eq_ignore_ascii_case(&platform.sha256) => {
                candidates.push(FetchedManifest {
                    manifest,
                    raw_json,
                    raw_sig,
                });
            }
            _ => continue,
        }
    }
    candidates.sort_by(|a, b| b.manifest.version().cmp(&a.manifest.version()));
    candidates.into_iter().next()
}

async fn ensure_package(
    app: &AppHandle,
    fetched: &FetchedManifest,
    version: &str,
    notes: &str,
) -> Result<PathBuf, String> {
    let entry = fetched.manifest.platform_entry()?;
    let dir = updates_root().join(version);
    std::fs::create_dir_all(&dir).map_err(|e| format!("Cannot create update cache: {e}"))?;
    let manifest_path = dir.join("manifest.json");
    let sig_path = dir.join("manifest.json.sig");
    std::fs::write(&manifest_path, &fetched.raw_json)
        .map_err(|e| format!("Cannot save cached manifest: {e}"))?;
    std::fs::write(&sig_path, fetched.raw_sig.trim())
        .map_err(|e| format!("Cannot save cached manifest signature: {e}"))?;

    let filename = package_filename(entry, version);
    let dest = dir.join(&filename);

    if dest.exists() {
        if let Ok(hash) = sha256_file(&dest) {
            if hash.eq_ignore_ascii_case(&entry.sha256) {
                return Ok(dest);
            }
        }
        let _ = std::fs::remove_file(&dest);
    }

    let part_path = dir.join(format!("{filename}.part"));
    let _ = std::fs::remove_file(&part_path);
    emit_status(
        app,
        UpdateStatus::Downloading {
            version: version.to_string(),
            notes: notes.to_string(),
            percent: 0,
        },
    );

    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .connect_timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Cannot build HTTP client: {e}"))?;
    let response = client
        .get(&entry.url)
        .send()
        .await
        .map_err(|e| format!("Could not download update package: {e}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "Update server returned {} for package",
            response.status()
        ));
    }
    let total = response.content_length().unwrap_or(entry.size).max(1);

    let mut file = tokio::fs::File::create(&part_path)
        .await
        .map_err(|e| format!("Cannot create package file: {e}"))?;
    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    let mut last_percent = 0u32;
    let mut stream = response.bytes_stream();
    let mut failure: Option<String> = None;

    while let Some(chunk) = stream.next().await {
        match chunk {
            Ok(chunk) => {
                if let Err(e) = file.write_all(&chunk).await {
                    failure = Some(format!("Cannot write update package: {e}"));
                    break;
                }
                hasher.update(&chunk);
                downloaded += chunk.len() as u64;
                if last_emit.elapsed() >= Duration::from_millis(200) {
                    last_emit = Instant::now();
                    let percent = ((downloaded.min(total) as u128 * 100 / total as u128) as u32).min(100);
                    if percent != last_percent {
                        last_percent = percent;
                        emit_status(
                            app,
                            UpdateStatus::Downloading {
                                version: version.to_string(),
                                notes: notes.to_string(),
                                percent,
                            },
                        );
                    }
                }
            }
            Err(e) => {
                failure = Some(format!("Error while downloading update: {e}"));
                break;
            }
        }
    }
    if let Err(e) = file.flush().await {
        if failure.is_none() {
            failure = Some(format!("Cannot flush update package: {e}"));
        }
    }
    drop(file);

    if let Some(error) = failure {
        let _ = std::fs::remove_file(&part_path);
        return Err(error);
    }

    let actual_hash = hex::encode(hasher.finalize());
    if !actual_hash.eq_ignore_ascii_case(&entry.sha256) {
        let _ = std::fs::remove_file(&part_path);
        return Err("Update package failed SHA256 verification".to_string());
    }
    std::fs::rename(&part_path, &dest).map_err(|e| format!("Cannot finalize update package: {e}"))?;
    Ok(dest)
}

/// Check the signed manifest and download the update in the background.
pub async fn check_and_download(app: AppHandle, manual: bool) -> Result<(), String> {
    let manager = app.state::<UpdateManager>();
    let _guard = manager.lock.lock().await;
    let current_version = env!("CARGO_PKG_VERSION");

    emit_status(&app, UpdateStatus::Checking { manual });
    let fetched = match fetch_verified_manifest().await {
        Ok(fetched) => fetched,
        Err(error) => {
            if let Some(cached) = find_cached_ready(current_version) {
                emit_status(
                    &app,
                    UpdateStatus::Ready {
                        version: cached.manifest.version.clone(),
                        notes: cached.manifest.notes.clone(),
                    },
                );
                return Ok(());
            }
            emit_status(
                &app,
                UpdateStatus::Error {
                    message: error.clone(),
                    manual,
                },
            );
            return Err(error);
        }
    };

    if !fetched.manifest.is_newer_than(current_version) {
        emit_status(
            &app,
            UpdateStatus::UpToDate {
                version: current_version.to_string(),
                manual,
            },
        );
        return Ok(());
    }

    let version = fetched.manifest.version.clone();
    let notes = fetched.manifest.notes.clone();
    match ensure_package(&app, &fetched, &version, &notes).await {
        Ok(_package) => {
            emit_status(
                &app,
                UpdateStatus::Ready {
                    version,
                    notes,
                },
            );
            Ok(())
        }
        Err(error) => {
            emit_status(
                &app,
                UpdateStatus::Error {
                    message: error.clone(),
                    manual,
                },
            );
            Err(error)
        }
    }
}

pub fn is_update_ready(app: &AppHandle) -> bool {
    matches!(status_snapshot(app), UpdateStatus::Ready { .. })
}

/// Launch the installed updater binary and wait for this process to exit.
pub fn spawn_update_installer() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| format!("Cannot locate current executable: {e}"))?;
    let dir = exe
        .parent()
        .ok_or_else(|| "Cannot locate installation folder".to_string())?;
    let installer = dir.join(if cfg!(windows) {
        "installer.exe"
    } else {
        "installer"
    });
    if !installer.exists() {
        return Err("The update installer was not found in the installation folder".to_string());
    }
    let pid = std::process::id().to_string();
    std::process::Command::new(&installer)
        .args(["--update", "--wait-pid", &pid, "--launch"])
        // Keep the installer's cwd outside the install folder so Windows does not
        // lock the directory and block the update swap.
        .current_dir(std::env::temp_dir())
        .spawn()
        .map_err(|e| format!("Could not launch update installer: {e}"))?;
    Ok(())
}

#[tauri::command]
pub async fn check_for_updates(app: AppHandle) -> Result<serde_json::Value, String> {
    check_and_download(app.clone(), true).await?;
    let status = status_snapshot(&app);
    let current = env!("CARGO_PKG_VERSION");
    Ok(match &status {
        UpdateStatus::Ready { version, notes } => json!({
            "currentVersion": current,
            "latestVersion": version,
            "isNewer": true,
            "releaseNotes": notes,
            "htmlUrl": format!("https://github.com/esponjosin/VeloxDownloader/releases/tag/v{version}"),
            "ready": true,
            "downloading": false,
            "status": status,
        }),
        UpdateStatus::Downloading { version, notes, percent } => json!({
            "currentVersion": current,
            "latestVersion": version,
            "isNewer": true,
            "releaseNotes": notes,
            "htmlUrl": format!("https://github.com/esponjosin/VeloxDownloader/releases/tag/v{version}"),
            "ready": false,
            "downloading": true,
            "percent": percent,
            "status": status,
        }),
        UpdateStatus::UpToDate { version, .. } => json!({
            "currentVersion": current,
            "latestVersion": version,
            "isNewer": false,
            "releaseNotes": "",
            "htmlUrl": "",
            "ready": false,
            "downloading": false,
            "status": status,
        }),
        _ => json!({
            "currentVersion": current,
            "latestVersion": current,
            "isNewer": false,
            "releaseNotes": "",
            "htmlUrl": "",
            "ready": false,
            "downloading": false,
            "status": status,
        }),
    })
}

#[tauri::command]
pub fn get_update_status(app: AppHandle) -> serde_json::Value {
    json!({
        "currentVersion": env!("CARGO_PKG_VERSION"),
        "status": status_snapshot(&app),
    })
}

#[tauri::command]
pub async fn apply_update(app: AppHandle) -> Result<(), String> {
    let status = status_snapshot(&app);
    let UpdateStatus::Ready { version, .. } = status else {
        return Err("No update is ready to apply".to_string());
    };
    log::info!("Applying update to version {}", version);
    {
        let state = app.state::<std::sync::Arc<crate::AppState>>();
        crate::notify_app_closing(&state, "update");
    }
    spawn_update_installer()?;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEST_PUBKEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEQ4RDkzQUEwQzY2NjM1M0IKUldRN05XYkdvRHJaMkJkMnZqK3dhS1U3ZVQwQVhteTk2dDQzSHZ4RENETDBkd0gydm1RU1o3Q1gK";
    const FIXTURE_DATA: &[u8] = br#"{"version":"0.2.0","pub_date":"2026-12-20T15:00:00Z","notes":"test","platforms":{}}"#;
    const FIXTURE_SIG: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVRN05XYkdvRHJaMkIwK1dxanFLdEVEc2d2TWJWQTdMSDJuQ3lNWDZHUWc5VDdSM3JpeTZ3T0RXQnp4UklRSXhMV2JIOEVISWl5K0xXUzc2a1dPa1E0Vjh1RnlxTWRNd3drPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3NjQ3ODQ4CWZpbGU6bWFuaWZlc3QtZml4dHVyZS5qc29uClZJS0RwbTZiTVFHOXJDTDlJMG53MmhWUEhXSkFaQnh2MnpNVWJlOWFkajczYzZhMFNVczVFaDU3MWlmNDA4TWFvajJtdlV5VzdBY0QzaDN4M25uT0JnPT0K";

    #[test]
    fn verifies_manifest_signature() {
        let public_key = decode_public_key(TEST_PUBKEY).unwrap();
        let raw = STANDARD.decode(FIXTURE_SIG.trim()).unwrap();
        let text = String::from_utf8(raw).unwrap();
        let signature = Signature::decode(&text).unwrap();
        public_key.verify(FIXTURE_DATA, &signature, false).unwrap();
        assert!(public_key.verify(b"tampered", &signature, false).is_err());
    }

    #[test]
    fn compares_versions_with_prereleases() {
        let manifest = Manifest {
            version: "0.2.0".to_string(),
            pub_date: String::new(),
            notes: String::new(),
            platforms: HashMap::new(),
        };
        assert!(manifest.is_newer_than("0.1.0"));
        assert!(manifest.is_newer_than("0.2.0-rc.2"));
        assert!(!manifest.is_newer_than("0.2.0"));
        assert!(!manifest.is_newer_than("0.3.1"));
    }

    #[test]
    fn hashes_files() {
        let dir = std::env::temp_dir().join(format!("velox-updater-hash-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("data.bin");
        std::fs::write(&file, b"hello").unwrap();
        let mut hasher = Sha256::new();
        hasher.update(b"hello");
        assert_eq!(sha256_file(&file).unwrap(), hex::encode(hasher.finalize()));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
