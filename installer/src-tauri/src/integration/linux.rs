use anyhow::{bail, Result};
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::paths;

pub fn check_runtime_dependencies() -> Result<()> {
    let output = Command::new("ldconfig").arg("-p").output();
    let listing = match output {
        Ok(out) => String::from_utf8_lossy(&out.stdout).to_string(),
        Err(_) => return Ok(()),
    };
    let required = [
        ("libwebkit2gtk-4.1.so", "libwebkit2gtk-4.1-0"),
        ("libgtk-3.so", "libgtk-3-0"),
        ("libayatana-appindicator3.so", "libayatana-appindicator3-1"),
    ];
    let missing: Vec<&str> = required
        .iter()
        .filter(|(lib, _)| !listing.contains(lib))
        .map(|(_, package)| *package)
        .collect();
    if missing.is_empty() {
        return Ok(());
    }
    bail!(
        "Missing runtime libraries: {}. Debian/Ubuntu: sudo apt install libwebkit2gtk-4.1-0 libgtk-3-0 libayatana-appindicator3-1",
        missing.join(", ")
    )
}

fn applications_dir() -> PathBuf {
    paths::applications_dir()
}

fn desktop_shortcut_path() -> Option<PathBuf> {
    let desktop = Command::new("xdg-user-dir")
        .arg("DESKTOP")
        .output()
        .ok()
        .and_then(|out| {
            let path = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let home = dirs::home_dir()
                .map(|h| h.to_string_lossy().to_string())
                .unwrap_or_default();
            if path.is_empty() || path == home {
                None
            } else {
                Some(PathBuf::from(path))
            }
        })
        .or_else(dirs::desktop_dir)?;
    Some(desktop.join("velox-downloader.desktop"))
}

pub fn desktop_shortcut_exists() -> bool {
    desktop_shortcut_path().map(|p| p.exists()).unwrap_or(false)
}

fn desktop_entry(app_exe: &Path) -> String {
    let exec = app_exe.to_string_lossy();
    let exec = if exec.contains(' ') {
        format!("\"{exec}\"")
    } else {
        exec.to_string()
    };
    format!(
        "[Desktop Entry]\nType=Application\nName=Velox Downloader\nComment=Gestor de descargas\nExec={exec}\nIcon=velox-downloader\nTerminal=false\nCategories=Network;FileTransfer;\nStartupWMClass=velox-downloader\n"
    )
}

pub fn integrate(
    install_dir: &Path,
    app_exe: &Path,
    _version: &str,
    desktop_shortcut: bool,
) -> Result<()> {
    let entry = desktop_entry(app_exe);

    let apps_dir = applications_dir();
    fs::create_dir_all(&apps_dir)?;
    let desktop_file = apps_dir.join("velox-downloader.desktop");
    fs::write(&desktop_file, &entry)?;
    let _ = fs::set_permissions(&desktop_file, fs::Permissions::from_mode(0o755));

    let icon_src = install_dir.join("resources").join("icon.png");
    let icon_dir = paths::icon_dir();
    fs::create_dir_all(&icon_dir)?;
    if icon_src.exists() {
        let _ = fs::copy(&icon_src, icon_dir.join("velox-downloader.png"));
    }

    if desktop_shortcut {
        if let Some(path) = desktop_shortcut_path() {
            if let Some(parent) = path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            fs::write(&path, &entry)?;
            let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o755));
        }
    }

    crate::native_host::register_for(app_exe)?;

    let _ = Command::new("update-desktop-database")
        .arg(&apps_dir)
        .output();
    let _ = Command::new("gtk-update-icon-cache")
        .args(["-f", "-t"])
        .arg(paths::icon_dir().join("..").join(".."))
        .output();
    Ok(())
}

pub fn unintegrate(_install_dir: &Path) -> Result<()> {
    let desktop_file = applications_dir().join("velox-downloader.desktop");
    if desktop_file.exists() {
        let _ = fs::remove_file(&desktop_file);
    }
    if let Some(path) = desktop_shortcut_path() {
        if path.exists() {
            let _ = fs::remove_file(path);
        }
    }
    let icon = paths::icon_dir().join("velox-downloader.png");
    if icon.exists() {
        let _ = fs::remove_file(icon);
    }
    crate::native_host::unregister()?;
    let _ = Command::new("update-desktop-database")
        .arg(applications_dir())
        .output();
    Ok(())
}
