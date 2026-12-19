use anyhow::{bail, Context, Result};
use std::fs;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
use winreg::RegKey;

use crate::events::Reporter;
use crate::paths;

const UNINSTALL_SUBKEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\VeloxDownloader";
const WEBVIEW2_GUID: &str = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub fn show_native_error(message: &str) {
    use std::os::windows::ffi::OsStrExt;
    let wide: Vec<u16> = std::ffi::OsStr::new(message)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let title: Vec<u16> = "Velox Setup".encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        windows_sys::Win32::UI::WindowsAndMessaging::MessageBoxW(
            std::ptr::null_mut(),
            wide.as_ptr(),
            title.as_ptr(),
            windows_sys::Win32::UI::WindowsAndMessaging::MB_OK
                | windows_sys::Win32::UI::WindowsAndMessaging::MB_ICONERROR,
        );
    }
}

fn read_webview2_version() -> Option<String> {
    let candidates = [
        (
            HKEY_LOCAL_MACHINE,
            format!(r"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{WEBVIEW2_GUID}"),
        ),
        (
            HKEY_LOCAL_MACHINE,
            format!(r"SOFTWARE\Microsoft\EdgeUpdate\Clients\{WEBVIEW2_GUID}"),
        ),
        (
            HKEY_CURRENT_USER,
            format!(r"Software\Microsoft\EdgeUpdate\Clients\{WEBVIEW2_GUID}"),
        ),
    ];
    for (root, subkey) in candidates {
        let key = RegKey::predef(root).open_subkey(&subkey);
        if let Ok(key) = key {
            if let Ok(pv) = key.get_value::<String, _>("pv") {
                let pv = pv.trim();
                if !pv.is_empty() && pv != "0.0.0.0" {
                    return Some(pv.to_string());
                }
            }
        }
    }
    None
}

/// Ensure WebView2 is available before creating the Tauri window.
/// Returns Err with a user-facing message if it cannot be installed.
pub fn ensure_webview2() -> Result<()> {
    if read_webview2_version().is_some() {
        return Ok(());
    }

    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    let bootstrapper = std::env::temp_dir().join("MicrosoftEdgeWebview2Setup.exe");
    let url = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";
    runtime.block_on(async {
        let client = reqwest::Client::builder()
            .user_agent("VeloxSetup")
            .timeout(Duration::from_secs(120))
            .build()?;
        let response = client.get(url).send().await?;
        if !response.status().is_success() {
            bail!("WebView2 bootstrapper download failed: {}", response.status());
        }
        let bytes = response.bytes().await?;
        tokio::fs::write(&bootstrapper, &bytes).await?;
        Ok::<(), anyhow::Error>(())
    })
    .context("Could not download the WebView2 bootstrapper")?;

    let status = std::process::Command::new(&bootstrapper)
        .args(["/silent", "/install"])
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .context("Could not run the WebView2 bootstrapper")?;

    if read_webview2_version().is_none() {
        // Silent install can fail if Windows needs an elevation prompt or a
        // visible installer UI; retry interactively before giving up.
        let _ = std::process::Command::new(&bootstrapper)
            .arg("/install")
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }

    let _ = fs::remove_file(&bootstrapper);
    if read_webview2_version().is_none() {
        bail!(
            "WebView2 could not be installed automatically (bootstrapper exit code: {:?})",
            status.code()
        );
    }
    Ok(())
}

fn start_menu_programs_dir() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("Microsoft")
        .join("Windows")
        .join("Start Menu")
        .join("Programs")
}

fn desktop_dir() -> PathBuf {
    dirs::desktop_dir().unwrap_or_else(|| {
        dirs::home_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("Desktop")
    })
}

fn create_shortcut(lnk_path: &Path, app_exe: &Path) -> Result<()> {
    if let Some(parent) = lnk_path.parent() {
        fs::create_dir_all(parent)?;
    }
    let link = mslnk::ShellLink::new(app_exe)
        .with_context(|| format!("Cannot create shortcut target {}", app_exe.display()))?;
    // Let Windows use the icon embedded in the target executable.
    // mslnk stores the icon location verbatim and appending ",0" produced an
    // invalid "path,0,0" value, which made Explorer show a blank white icon.
    link.create_lnk(lnk_path)
        .with_context(|| format!("Cannot write shortcut {}", lnk_path.display()))?;
    Ok(())
}

fn remove_shortcut_files() {
    let desktop = desktop_dir();
    let start_menu = start_menu_programs_dir().join("Velox Downloader.lnk");
    for path in [
        desktop.join("Velox Downloader.lnk"),
        desktop.join("VeloxDownloader.lnk"),
        start_menu,
        start_menu_programs_dir().join("VeloxDownloader.lnk"),
    ] {
        if path.exists() {
            let _ = fs::remove_file(path);
        }
    }
}

pub fn desktop_shortcut_exists() -> bool {
    desktop_dir().join("Velox Downloader.lnk").exists()
        || desktop_dir().join("VeloxDownloader.lnk").exists()
}

fn directory_size_kb(dir: &Path) -> u32 {
    fn walk(dir: &Path, total: &mut u64) {
        if let Ok(entries) = fs::read_dir(dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    walk(&path, total);
                } else if let Ok(meta) = entry.metadata() {
                    *total += meta.len();
                }
            }
        }
    }
    let mut bytes = 0u64;
    walk(dir, &mut bytes);
    (bytes / 1024).max(1) as u32
}

fn write_uninstall_entry(install_dir: &Path, app_exe: &Path, version: &str) -> Result<()> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (key, _) = hkcu.create_subkey(UNINSTALL_SUBKEY)?;
    let install_str = install_dir.to_string_lossy().to_string();
    let installer = paths::installer_exe(install_dir);
    let uninstall = format!("\"{}\" --uninstall", installer.display());
    let quiet_uninstall = format!("\"{}\" --uninstall --silent", installer.display());
    let icon = format!("{},0", app_exe.display());

    key.set_value("DisplayName", &"Velox Downloader")?;
    key.set_value("DisplayVersion", &version)?;
    key.set_value("Publisher", &"Velox Team")?;
    key.set_value("InstallLocation", &install_str)?;
    key.set_value("DisplayIcon", &icon)?;
    key.set_value("UninstallString", &uninstall)?;
    key.set_value("QuietUninstallString", &quiet_uninstall)?;
    key.set_value("NoModify", &1u32)?;
    key.set_value("NoRepair", &1u32)?;
    key.set_value("EstimatedSize", &directory_size_kb(install_dir))?;
    key.set_value(
        "URLInfoAbout",
        &"https://github.com/esponjosin/VeloxDownloader",
    )?;
    Ok(())
}

pub fn integrate(
    install_dir: &Path,
    app_exe: &Path,
    version: &str,
    desktop_shortcut: bool,
) -> Result<()> {
    write_uninstall_entry(install_dir, app_exe, version)?;

    create_shortcut(&start_menu_programs_dir().join("Velox Downloader.lnk"), app_exe)?;
    if desktop_shortcut {
        create_shortcut(&desktop_dir().join("Velox Downloader.lnk"), app_exe)?;
    }
    // Remove old NSIS shortcut names so migrations leave a single shortcut.
    let start_menu_old = start_menu_programs_dir().join("VeloxDownloader.lnk");
    if start_menu_old.exists() && start_menu_old != start_menu_programs_dir().join("Velox Downloader.lnk") {
        let _ = fs::remove_file(start_menu_old);
    }
    if desktop_shortcut {
        let desktop_old = desktop_dir().join("VeloxDownloader.lnk");
        if desktop_old.exists() {
            let _ = fs::remove_file(desktop_old);
        }
    }

    crate::native_host::register_for(app_exe)?;
    Ok(())
}

pub fn unintegrate(_install_dir: &Path) -> Result<()> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let _ = hkcu.delete_subkey_all(UNINSTALL_SUBKEY);
    remove_shortcut_files();
    crate::native_host::unregister()?;
    Ok(())
}

#[derive(Debug, Clone)]
pub struct OldNsisInstall {
    pub location: PathBuf,
    pub version: String,
    pub uninstaller: PathBuf,
}

fn strip_quotes(value: &str) -> String {
    value.trim().trim_matches('"').to_string()
}

/// Detect an installation created by the old NSIS installer (v0.1.0).
pub fn detect_old_nsis() -> Option<OldNsisInstall> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let key = hkcu.open_subkey(UNINSTALL_SUBKEY).ok()?;

    let uninstall_raw: String = key.get_value("UninstallString").ok()?;
    let uninstall_str = strip_quotes(
        uninstall_raw
            .split(" --")
            .next()
            .unwrap_or(&uninstall_raw)
            .trim(),
    );
    let uninstaller = PathBuf::from(&uninstall_str);
    if uninstaller
        .file_name()
        .map(|n| !n.eq_ignore_ascii_case("uninstall.exe"))
        .unwrap_or(true)
    {
        return None;
    }
    if !uninstaller.exists() {
        return None;
    }

    let location = key
        .get_value::<String, _>("InstallLocation")
        .ok()
        .map(|v| PathBuf::from(strip_quotes(&v)))
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| {
            uninstaller
                .parent()
                .map(|p| p.to_path_buf())
                .unwrap_or_default()
        });
    let version: String = key
        .get_value("DisplayVersion")
        .unwrap_or_else(|_| "0.0.0".to_string());

    Some(OldNsisInstall {
        location,
        version,
        uninstaller,
    })
}

pub async fn uninstall_old_nsis(old: &OldNsisInstall, reporter: &Reporter) {
    if !old.location.exists() {
        return;
    }
    reporter.log(format!(
        "Migrating from previous NSIS installation at {}",
        old.location.display()
    ));
    crate::process::kill_processes_in_dir(&old.location, reporter).await;

    let child = std::process::Command::new(&old.uninstaller)
        .arg("/S")
        .current_dir(&old.location)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
    match child {
        Ok(mut child) => {
            let start = Instant::now();
            loop {
                match child.try_wait() {
                    Ok(Some(_)) => break,
                    Ok(None) if start.elapsed() < Duration::from_secs(60) => {
                        std::thread::sleep(Duration::from_millis(150));
                    }
                    _ => {
                        let _ = child.kill();
                        break;
                    }
                }
            }
            // NSIS uninstallers often copy themselves to TEMP and return early.
            let wait_start = Instant::now();
            while old.location.exists() && wait_start.elapsed() < Duration::from_secs(20) {
                std::thread::sleep(Duration::from_millis(200));
            }
            if old.location.exists() {
                reporter.log("Old uninstaller did not remove its folder completely");
                let _ = fs::remove_dir_all(&old.location);
            } else {
                reporter.log("Old NSIS installation removed");
            }
        }
        Err(error) => {
            reporter.log(format!("Could not run old uninstaller: {error}"));
        }
    }
}
