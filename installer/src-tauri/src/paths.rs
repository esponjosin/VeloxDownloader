use std::path::{Path, PathBuf};

/// Fixed per-user install folder.
///
/// Windows: `%LOCALAPPDATA%\Programs\VeloxDownloader` (standard per-user programs dir).
/// Linux: `~/.local/share/velox-downloader`.
pub fn install_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        base_local_data_dir()
            .join("Programs")
            .join("VeloxDownloader")
    }
    #[cfg(not(target_os = "windows"))]
    {
        base_local_data_dir().join("velox-downloader")
    }
}

fn base_local_data_dir() -> PathBuf {
    dirs::data_local_dir().unwrap_or_else(|| dirs::home_dir().unwrap_or_else(|| PathBuf::from(".")))
}

fn sibling(dir: &Path, suffix: &str) -> PathBuf {
    let name = dir
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "velox-downloader".to_string());
    dir.with_file_name(format!("{name}{suffix}"))
}

pub fn staging_dir() -> PathBuf {
    sibling(&install_dir(), ".staging")
}

pub fn backup_for(install_dir: &Path) -> PathBuf {
    sibling(install_dir, ".bak")
}

pub fn version_file(install_dir: &Path) -> PathBuf {
    install_dir.join("version.json")
}

pub fn app_exe_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "velox-downloader.exe"
    } else {
        "velox-downloader"
    }
}

pub fn installer_exe_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "installer.exe"
    } else {
        "installer"
    }
}

pub fn app_exe(install_dir: &Path) -> PathBuf {
    install_dir.join(app_exe_name())
}

pub fn installer_exe(install_dir: &Path) -> PathBuf {
    install_dir.join(installer_exe_name())
}

/// App configuration / checkpoints folder (same one the app uses).
pub fn config_dir() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("velox-downloader")
}

/// Folder for installer logs.
pub fn log_dir() -> PathBuf {
    #[cfg(target_os = "linux")]
    {
        dirs::state_dir()
            .unwrap_or_else(|| base_local_data_dir().join("state"))
            .join("velox-downloader")
    }
    #[cfg(not(target_os = "linux"))]
    {
        base_local_data_dir().join("velox-downloader").join("logs")
    }
}

pub fn log_file() -> PathBuf {
    #[cfg(target_os = "linux")]
    {
        log_dir().join("installer.log")
    }
    #[cfg(not(target_os = "linux"))]
    {
        log_dir().join("installer.log")
    }
}

/// Root folder of downloaded update packages.
pub fn updates_root() -> PathBuf {
    #[cfg(target_os = "linux")]
    {
        dirs::cache_dir()
            .unwrap_or_else(|| base_local_data_dir().join("cache"))
            .join("velox-downloader")
            .join("updates")
    }
    #[cfg(not(target_os = "linux"))]
    {
        base_local_data_dir()
            .join("velox-downloader")
            .join("updates")
    }
}

pub fn update_dir(version: &str) -> PathBuf {
    updates_root().join(version)
}

/// All app-owned data folders that may be deleted on uninstall (never the Downloads folder).
pub fn app_data_dirs() -> Vec<PathBuf> {
    let mut dirs_to_delete = vec![config_dir(), updates_root()];
    dirs_to_delete.push(log_dir());

    #[cfg(target_os = "linux")]
    {
        dirs_to_delete.push(
            base_local_data_dir()
                .join("velox-downloader-data")
                .to_path_buf(),
        );
    }

    #[cfg(target_os = "windows")]
    {
        // Parent of logs/updates: %LOCALAPPDATA%\velox-downloader
        if let Some(parent) = updates_root().parent() {
            dirs_to_delete.push(parent.to_path_buf());
        }
    }

    dirs_to_delete.sort();
    dirs_to_delete.dedup();
    dirs_to_delete
}

#[cfg(target_os = "linux")]
pub fn applications_dir() -> PathBuf {
    base_local_data_dir().join("applications")
}

#[cfg(target_os = "linux")]
pub fn icon_dir() -> PathBuf {
    base_local_data_dir()
        .join("icons")
        .join("hicolor")
        .join("256x256")
        .join("apps")
}
