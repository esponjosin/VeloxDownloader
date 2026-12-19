use anyhow::{anyhow, bail, Context, Result};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::AppHandle;

use crate::cli::CliArgs;
use crate::consts::MAX_EXTRACT_BYTES;
use crate::download;
use crate::events::Reporter;
use crate::extract;
use crate::integration;
use crate::manifest::{self, Manifest, PlatformEntry};
use crate::paths;
use crate::process;
use crate::swap;
use crate::verify;

pub struct AppState {
    pub args: CliArgs,
    pub busy: AtomicBool,
    pub cancel: AtomicBool,
}

impl AppState {
    pub fn new(args: CliArgs) -> Arc<Self> {
        Arc::new(Self {
            args,
            busy: AtomicBool::new(false),
            cancel: AtomicBool::new(false),
        })
    }
}

struct BusyGuard<'a>(&'a AtomicBool);
impl<'a> BusyGuard<'a> {
    fn acquire(flag: &'a AtomicBool) -> Result<Self> {
        if flag.swap(true, Ordering::SeqCst) {
            bail!("Another operation is already running");
        }
        Ok(Self(flag))
    }
}
impl Drop for BusyGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

#[derive(Debug, Serialize)]
pub struct FlowOutcome {
    pub success: bool,
    pub launched: bool,
    pub up_to_date: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct InstallOpts {
    #[serde(default = "default_true")]
    pub create_desktop_shortcut: bool,
    #[serde(default = "default_true")]
    pub launch_after: bool,
}

fn default_true() -> bool {
    true
}

impl Default for InstallOpts {
    fn default() -> Self {
        Self {
            create_desktop_shortcut: true,
            launch_after: true,
        }
    }
}

#[derive(Debug, Deserialize, Default)]
pub struct UninstallOpts {
    #[serde(default)]
    pub delete_data: bool,
}

#[derive(Debug, Serialize)]
pub struct StateInfo {
    pub installed_version: String,
    pub latest_version: String,
    pub mode: String,
    pub notes: String,
    pub auto_start: bool,
    pub no_rounded: bool,
}

fn env_no_rounded() -> bool {
    std::env::var("VELOX_INSTALLER_NO_ROUNDED")
        .map(|value| {
            let value = value.trim().to_ascii_lowercase();
            value == "1" || value == "true"
        })
        .unwrap_or(false)
}

#[derive(Debug, Clone)]
struct FetchedManifest {
    manifest: Manifest,
    raw_json: Vec<u8>,
    raw_sig: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct VersionFile {
    version: String,
    installed_at: String,
}

fn check_cancel(state: &AppState) -> Result<()> {
    if state.cancel.load(Ordering::SeqCst) {
        bail!("cancelled");
    }
    Ok(())
}

pub fn read_installed_version() -> Option<String> {
    let file = paths::version_file(&paths::install_dir());
    if let Ok(content) = fs::read_to_string(&file) {
        if let Ok(parsed) = serde_json::from_str::<VersionFile>(&content) {
            if !parsed.version.trim().is_empty() {
                return Some(parsed.version);
            }
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(old) = integration::windows::detect_old_nsis() {
            return Some(old.version);
        }
    }
    None
}

fn write_version_file(dir: &Path, version: &str) -> Result<()> {
    let payload = VersionFile {
        version: version.to_string(),
        installed_at: chrono::Utc::now().to_rfc3339(),
    };
    fs::write(paths::version_file(dir), serde_json::to_string_pretty(&payload)?)?;
    Ok(())
}

async fn fetch_remote_manifest(reporter: &Reporter) -> Result<FetchedManifest> {
    let url = crate::consts::manifest_url();
    reporter.log(format!("Fetching manifest from {url}"));
    let raw_json = download::fetch_bytes(&url, Duration::from_secs(10))
        .await
        .context("Could not download the release manifest")?;
    let raw_sig = download::fetch_text(&format!("{url}.sig"), Duration::from_secs(10))
        .await
        .context("Could not download the manifest signature")?;
    verify::verify_manifest_signature(&raw_json, &raw_sig)
        .context("Manifest signature is not valid")?;
    let manifest = Manifest::parse_verified(&raw_json)?;
    Ok(FetchedManifest {
        manifest,
        raw_json,
        raw_sig,
    })
}

fn find_cached_manifest(reporter: &Reporter) -> Option<FetchedManifest> {
    let root = paths::updates_root();
    let entries = fs::read_dir(&root).ok()?;
    let mut candidates: Vec<FetchedManifest> = Vec::new();
    for entry in entries.flatten() {
        if !entry.path().is_dir() {
            continue;
        }
        let json_path = entry.path().join("manifest.json");
        let sig_path = entry.path().join("manifest.json.sig");
        let (raw_json, raw_sig) = match (fs::read(&json_path), fs::read_to_string(&sig_path)) {
            (Ok(json), Ok(sig)) => (json, sig),
            _ => continue,
        };
        match verify::verify_manifest_signature(&raw_json, &raw_sig)
            .and_then(|_| Manifest::parse_verified(&raw_json))
        {
            Ok(manifest) => candidates.push(FetchedManifest {
                manifest,
                raw_json,
                raw_sig,
            }),
            Err(error) => {
                reporter.log(format!(
                    "Ignoring cached manifest in {}: {error}",
                    entry.path().display()
                ));
            }
        }
    }
    candidates.sort_by(|a, b| {
        let va = a.manifest.version().ok();
        let vb = b.manifest.version().ok();
        vb.cmp(&va)
    });
    candidates.into_iter().next()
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
    let safe = candidate
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        && candidate.ends_with(".tar.zst");
    if safe && !candidate.is_empty() {
        candidate.to_string()
    } else {
        format!(
            "velox-downloader-{version}-{}.tar.zst",
            manifest::asset_suffix()
        )
    }
}

fn write_manifest_cache(version_dir: &Path, fetched: &FetchedManifest) -> Result<()> {
    fs::create_dir_all(version_dir)?;
    fs::write(version_dir.join("manifest.json"), &fetched.raw_json)?;
    fs::write(
        version_dir.join("manifest.json.sig"),
        fetched.raw_sig.trim(),
    )?;
    Ok(())
}

async fn prepare_package(
    state: &AppState,
    fetched: &FetchedManifest,
    reporter: &Reporter,
) -> Result<PathBuf> {
    check_cancel(state)?;
    let entry = fetched.manifest.platform_entry()?;
    let version_dir = paths::update_dir(&fetched.manifest.version);
    fs::create_dir_all(&version_dir)?;
    write_manifest_cache(&version_dir, fetched)?;

    let filename = package_filename(entry, &fetched.manifest.version);
    let dest = version_dir.join(&filename);

    if let Some(requested) = &state.args.package {
        let updates_root = paths::updates_root();
        let _ = fs::create_dir_all(&updates_root);
        let requested_canonical = fs::canonicalize(requested)
            .with_context(|| format!("Package not found: {}", requested.display()))?;
        if !process::path_is_inside(&requested_canonical, &updates_root) {
            bail!("Package path must be inside the updates cache");
        }
        match verify::verify_file_hash(&requested_canonical, &entry.sha256) {
            Ok(()) => {
                reporter.log(format!(
                    "Using cached package {}",
                    requested_canonical.display()
                ));
                return Ok(requested_canonical);
            }
            Err(error) => {
                reporter.log(format!(
                    "Ignoring cached package provided by app: {error}"
                ));
            }
        }
    }

    if dest.exists() {
        match verify::verify_file_hash(&dest, &entry.sha256) {
            Ok(()) => {
                reporter.log(format!("Cached package is valid: {}", dest.display()));
                return Ok(dest);
            }
            Err(error) => {
                reporter.log(format!("Cached package is corrupted ({error}), downloading again"));
                let _ = fs::remove_file(&dest);
            }
        }
    }

    let part_path = dest.with_file_name(format!("{filename}.part"));
    let _ = fs::remove_file(&part_path);
    reporter.progress("downloading", 5, 0, entry.size);

    let mut last_percent = 0u32;
    let outcome = download::download_to_file(&entry.url, &part_path, &state.cancel, |done, total| {
        let total = total.unwrap_or(entry.size).max(1);
        let percent = (5 + ((done.min(total) as u128 * 70 / total as u128) as u32)).min(75);
        if percent != last_percent {
            last_percent = percent;
            reporter.progress("downloading", percent, done, total);
        }
    })
    .await
    .context("Could not download the update package")?;

    check_cancel(state)?;
    reporter.progress("verifying", 76, outcome.bytes, outcome.bytes);
    reporter.log(format!("Downloaded {} bytes, verifying SHA256", outcome.bytes));
    if !outcome.sha256.eq_ignore_ascii_case(&entry.sha256) {
        let _ = fs::remove_file(&part_path);
        bail!("Downloaded package failed SHA256 verification");
    }
    verify::verify_file_hash(&part_path, &entry.sha256)?;
    fs::rename(&part_path, &dest)?;
    reporter.progress("verifying", 80, outcome.bytes, outcome.bytes);
    reporter.log("Package verified");
    Ok(dest)
}

fn cleanup_old_cache(keep_version: &str) {
    let root = paths::updates_root();
    if let Ok(entries) = fs::read_dir(&root) {
        for entry in entries.flatten() {
            if entry.path().is_dir() {
                if entry.file_name().to_string_lossy() == keep_version {
                    continue;
                }
                let _ = fs::remove_dir_all(entry.path());
            }
        }
    }
}

fn extract_package(
    state: &AppState,
    package: &Path,
    version: &str,
    reporter: &Reporter,
) -> Result<PathBuf> {
    let staging = paths::staging_dir();
    swap::cleanup_staging(&staging);
    reporter.progress("installing", 82, 0, 0);
    reporter.log(format!("Extracting package to {}", staging.display()));

    let extraction = extract::extract_tar_zst(package, &staging, Some(&state.cancel));
    let stats = match extraction {
        Ok(stats) => stats,
        Err(error) => {
            swap::cleanup_staging(&staging);
            return Err(error).context("Could not extract package");
        }
    };
    reporter.log(format!(
        "Extracted {} files ({:.1} MB)",
        stats.files,
        stats.bytes as f64 / 1_048_576.0
    ));

    let app_exe = paths::app_exe(&staging);
    if !app_exe.exists() {
        swap::cleanup_staging(&staging);
        bail!("Package does not contain the application executable");
    }
    let installer_exe = paths::installer_exe(&staging);
    if !installer_exe.exists() {
        swap::cleanup_staging(&staging);
        bail!("Package does not contain the installer executable");
    }
    if stats.bytes > MAX_EXTRACT_BYTES {
        swap::cleanup_staging(&staging);
        bail!("Extracted package is too large");
    }
    write_version_file(&staging, version)?;
    check_cancel(state)?;
    reporter.progress("installing", 88, 0, 0);
    Ok(staging)
}

async fn migrate_old_nsis_if_needed(install_dir: &Path, reporter: &Reporter) {
    #[cfg(target_os = "windows")]
    {
        if let Some(old) = integration::windows::detect_old_nsis() {
            let same_location = process::path_is_inside(&old.location, install_dir)
                && process::path_is_inside(install_dir, &old.location);
            if same_location {
                reporter.log("Detected previous NSIS installation in the same folder; upgrading in place");
            } else {
                integration::windows::uninstall_old_nsis(&old, reporter).await;
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (install_dir, reporter);
    }
}

async fn install_inner(
    state: &AppState,
    app: Option<AppHandle>,
    opts: &InstallOpts,
) -> Result<FlowOutcome> {
    let reporter = Reporter::new(app);
    let install_dir = paths::install_dir();
    integration::check_runtime_dependencies()?;

    reporter.progress("checking", 2, 0, 0);
    let fetched = fetch_remote_manifest(&reporter).await?;
    let version = fetched.manifest.version.clone();
    reporter.log(format!(
        "Latest version is {version} ({})",
        manifest::platform_key()
    ));
    if let Some(installed) = read_installed_version() {
        if fetched.manifest.is_older_than(&installed) {
            bail!(
                "Refusing to downgrade from {installed} to {version}"
            );
        }
    }
    check_cancel(state)?;

    let package = prepare_package(state, &fetched, &reporter).await?;
    check_cancel(state)?;

    reporter.progress("installing", 80, 0, 0);
    if install_dir.exists() {
        reporter.log("Closing running Velox processes");
        process::kill_processes_in_dir(&install_dir, &reporter).await;
    }
    migrate_old_nsis_if_needed(&install_dir, &reporter).await;
    check_cancel(state)?;

    let staging = extract_package(state, &package, &version, &reporter)?;

    reporter.progress("integrating", 90, 0, 0);
    let app_exe = paths::app_exe(&install_dir);
    let guard = swap::SwapGuard::begin(&install_dir, &staging)?;
    if let Err(error) =
        integration::integrate(&install_dir, &app_exe, &version, opts.create_desktop_shortcut)
    {
        let _ = guard.rollback();
        return Err(error).context("System integration failed; previous installation was restored");
    }
    guard.commit()?;
    reporter.log("Installation files are in place");

    #[cfg(target_os = "windows")]
    {
        let old_uninstaller = install_dir.join("uninstall.exe");
        if old_uninstaller.exists() {
            let _ = fs::remove_file(old_uninstaller);
        }
    }
    swap::cleanup_staging(&staging);
    cleanup_old_cache(&version);
    reporter.progress("integrating", 98, 0, 0);

    let mut launched = false;
    if opts.launch_after {
        integration::launch_app(&app_exe)?;
        launched = true;
        reporter.log("Launched Velox Downloader");
    }
    reporter.progress("integrating", 100, 0, 0);
    reporter.log(format!("Velox Downloader {version} installed successfully"));

    Ok(FlowOutcome {
        success: true,
        launched,
        up_to_date: false,
        version: Some(version),
    })
}

async fn update_inner(state: &AppState, app: Option<AppHandle>) -> Result<FlowOutcome> {
    let reporter = Reporter::new(app.clone());
    let install_dir = paths::install_dir();
    integration::check_runtime_dependencies()?;

    reporter.progress("checking", 2, 0, 0);
    let fetched = match fetch_remote_manifest(&reporter).await {
        Ok(fetched) => fetched,
        Err(error) => {
            reporter.log(format!("Could not fetch manifest: {error}"));
            match find_cached_manifest(&reporter) {
                Some(cached) => {
                    reporter.log(format!(
                        "Using cached signed manifest for version {}",
                        cached.manifest.version
                    ));
                    cached
                }
                None => return Err(error),
            }
        }
    };

    let installed = read_installed_version();
    let Some(installed_version) = installed else {
        reporter.log("Velox Downloader is not installed yet; performing a full install");
        let opts = InstallOpts {
            create_desktop_shortcut: true,
            launch_after: state.args.launch,
        };
        let outcome = install_inner(state, app, &opts).await?;
        return Ok(outcome);
    };

    if fetched.manifest.is_older_than(&installed_version) {
        bail!(
            "Refusing to downgrade from {installed_version} to {}",
            fetched.manifest.version
        );
    }
    if !fetched.manifest.is_newer_than(&installed_version) {
        reporter.log(format!(
            "Velox Downloader is already up to date ({installed_version})"
        ));
        reporter.progress("checking", 100, 0, 0);
        return Ok(FlowOutcome {
            success: true,
            launched: false,
            up_to_date: true,
            version: Some(installed_version),
        });
    }
    let version = fetched.manifest.version.clone();
    reporter.log(format!("Updating from {installed_version} to {version}"));
    check_cancel(state)?;

    if let Some(pid) = state.args.wait_pid {
        reporter.log(format!("Waiting for Velox Downloader (PID {pid}) to close"));
        if !process::wait_pid_exit(pid, Duration::from_secs(30)).await {
            bail!("Velox Downloader is still running (PID {pid}). Close it and try again.");
        }
    }
    check_cancel(state)?;

    let package = prepare_package(state, &fetched, &reporter).await?;
    check_cancel(state)?;

    reporter.progress("installing", 80, 0, 0);
    reporter.log("Closing processes from the installation folder");
    process::kill_processes_in_dir(&install_dir, &reporter).await;
    check_cancel(state)?;

    let staging = extract_package(state, &package, &version, &reporter)?;
    check_cancel(state)?;

    reporter.progress("integrating", 90, 0, 0);
    let app_exe = paths::app_exe(&install_dir);
    let desktop_shortcut = integration::desktop_shortcut_exists();
    let guard = swap::SwapGuard::begin(&install_dir, &staging)?;
    if let Err(error) =
        integration::integrate(&install_dir, &app_exe, &version, desktop_shortcut)
    {
        let _ = guard.rollback();
        return Err(error).context("System integration failed; previous installation was restored");
    }
    guard.commit()?;
    swap::cleanup_staging(&staging);
    cleanup_old_cache(&version);
    reporter.progress("integrating", 98, 0, 0);

    let mut launched = false;
    if state.args.launch {
        integration::launch_app(&app_exe)?;
        launched = true;
        reporter.log("Launched Velox Downloader");
    }
    reporter.progress("integrating", 100, 0, 0);
    reporter.log(format!("Velox Downloader updated to {version}"));

    Ok(FlowOutcome {
        success: true,
        launched,
        up_to_date: false,
        version: Some(version),
    })
}

async fn uninstall_inner(
    state: &AppState,
    app: Option<AppHandle>,
    delete_data: bool,
) -> Result<FlowOutcome> {
    let reporter = Reporter::new(app);
    let install_dir = paths::install_dir();
    reporter.progress("uninstalling", 5, 0, 0);
    reporter.log(format!(
        "Uninstalling Velox Downloader from {}",
        install_dir.display()
    ));

    #[cfg(target_os = "windows")]
    {
        if let Some(old) = integration::windows::detect_old_nsis() {
            integration::windows::uninstall_old_nsis(&old, &reporter).await;
        }
    }

    reporter.progress("uninstalling", 25, 0, 0);
    process::kill_processes_in_dir(&install_dir, &reporter).await;

    reporter.progress("uninstalling", 45, 0, 0);
    if let Err(error) = integration::unintegrate(&install_dir) {
        reporter.log(format!("Unregistration warning: {error}"));
    }

    if install_dir.exists() {
        let mut removed = false;
        let mut last_error = None;
        for _ in 0..10 {
            match fs::remove_dir_all(&install_dir) {
                Ok(()) => {
                    removed = true;
                    break;
                }
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                    removed = true;
                    break;
                }
                Err(error) => {
                    last_error = Some(error);
                    tokio::time::sleep(Duration::from_millis(300)).await;
                }
            }
        }
        if !removed {
            return Err(anyhow!(
                "Could not remove {}: {}",
                install_dir.display(),
                last_error.map(|e| e.to_string()).unwrap_or_default()
            ));
        }
    }
    reporter.log("Application files removed");

    reporter.progress("uninstalling", 75, 0, 0);
    if delete_data {
        for dir in paths::app_data_dirs() {
            if dir.exists() {
                match fs::remove_dir_all(&dir) {
                    Ok(()) => reporter.log(format!("Removed {}", dir.display())),
                    Err(error) => reporter.log(format!(
                        "Could not remove {}: {error}",
                        dir.display()
                    )),
                }
            }
        }
    } else {
        reporter.log("Configuration and download data were kept");
    }

    let _ = state;
    reporter.progress("uninstalling", 100, 0, 0);
    reporter.log("Velox Downloader was uninstalled");
    Ok(FlowOutcome {
        success: true,
        launched: false,
        up_to_date: false,
        version: None,
    })
}

pub async fn run_install(
    state: Arc<AppState>,
    app: Option<AppHandle>,
    opts: InstallOpts,
) -> Result<FlowOutcome> {
    let _busy = BusyGuard::acquire(&state.busy)?;
    state.cancel.store(false, Ordering::SeqCst);
    install_inner(&state, app, &opts).await
}

pub async fn run_update(state: Arc<AppState>, app: Option<AppHandle>) -> Result<FlowOutcome> {
    let _busy = BusyGuard::acquire(&state.busy)?;
    state.cancel.store(false, Ordering::SeqCst);
    update_inner(&state, app).await
}

pub async fn run_uninstall(
    state: Arc<AppState>,
    app: Option<AppHandle>,
    opts: Option<UninstallOpts>,
) -> Result<FlowOutcome> {
    let _busy = BusyGuard::acquire(&state.busy)?;
    state.cancel.store(false, Ordering::SeqCst);
    let delete_data = opts
        .map(|o| o.delete_data)
        .unwrap_or(state.args.delete_data);
    uninstall_inner(&state, app, delete_data).await
}

pub async fn get_state_info(args: &CliArgs) -> Result<StateInfo> {
    let installed = read_installed_version().unwrap_or_default();
    match args.mode() {
        crate::cli::Mode::Uninstall => Ok(StateInfo {
            installed_version: installed,
            latest_version: String::new(),
            mode: "uninstall".to_string(),
            notes: String::new(),
            auto_start: false,
            no_rounded: env_no_rounded(),
        }),
        crate::cli::Mode::Update => Ok(StateInfo {
            installed_version: installed,
            latest_version: String::new(),
            mode: "update".to_string(),
            notes: String::new(),
            auto_start: true,
            no_rounded: env_no_rounded(),
        }),
        crate::cli::Mode::Default => {
            integration::check_runtime_dependencies()?;
            let reporter = Reporter::new(None);
            let fetched = fetch_remote_manifest(&reporter).await?;
            let latest = fetched.manifest.version.clone();
            let notes = fetched.manifest.notes.clone();
            let no_rounded = env_no_rounded();
            if installed.is_empty() {
                Ok(StateInfo {
                    installed_version: String::new(),
                    latest_version: latest,
                    mode: "install".to_string(),
                    notes,
                    auto_start: false,
                    no_rounded,
                })
            } else if fetched.manifest.is_newer_than(&installed) {
                Ok(StateInfo {
                    installed_version: installed,
                    latest_version: latest,
                    mode: "update".to_string(),
                    notes,
                    auto_start: false,
                    no_rounded,
                })
            } else {
                Ok(StateInfo {
                    installed_version: installed.clone(),
                    latest_version: installed,
                    mode: "up-to-date".to_string(),
                    notes,
                    auto_start: false,
                    no_rounded,
                })
            }
        }
    }
}

pub fn get_logs() -> Vec<String> {
    crate::logging::get_logs()
}
