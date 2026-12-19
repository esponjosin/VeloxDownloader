use anyhow::{Context, Result};
use std::fs;
use std::path::{Path, PathBuf};

use crate::paths;

/// Restore an orphaned backup left by a previous interrupted swap.
/// If both install and backup exist, the backup is a leftover and is removed.
pub fn recover_orphan(install_dir: &Path) -> Result<bool> {
    let backup = paths::backup_for(install_dir);
    if !install_dir.exists() && backup.exists() {
        fs::rename(&backup, install_dir).with_context(|| {
            format!(
                "Cannot restore backup {} to {}",
                backup.display(),
                install_dir.display()
            )
        })?;
        return Ok(true);
    }
    if install_dir.exists() && backup.exists() {
        let _ = fs::remove_dir_all(&backup);
    }
    Ok(false)
}

pub struct SwapGuard {
    install_dir: PathBuf,
    backup_dir: PathBuf,
    had_install: bool,
    finished: bool,
}

impl SwapGuard {
    /// Executes steps 1-3 of the atomic swap.
    pub fn begin(install_dir: &Path, staging_dir: &Path) -> Result<Self> {
        let backup_dir = paths::backup_for(install_dir);

        if backup_dir.exists() {
            fs::remove_dir_all(&backup_dir)
                .with_context(|| format!("Cannot remove old backup {}", backup_dir.display()))?;
        }

        let had_install = install_dir.exists();
        if had_install {
            fs::rename(install_dir, &backup_dir).with_context(|| {
                format!(
                    "Cannot move {} to {}",
                    install_dir.display(),
                    backup_dir.display()
                )
            })?;
        }

        if let Err(error) = fs::rename(staging_dir, install_dir) {
            if had_install {
                let _ = fs::rename(&backup_dir, install_dir);
            }
            return Err(error).with_context(|| {
                format!(
                    "Cannot move staging {} to {}",
                    staging_dir.display(),
                    install_dir.display()
                )
            });
        }

        Ok(Self {
            install_dir: install_dir.to_path_buf(),
            backup_dir,
            had_install,
            finished: false,
        })
    }

    /// Called after integration succeeded: removes the backup.
    pub fn commit(mut self) -> Result<()> {
        self.finished = true;
        if self.had_install && self.backup_dir.exists() {
            fs::remove_dir_all(&self.backup_dir).with_context(|| {
                format!("Cannot remove backup {}", self.backup_dir.display())
            })?;
        }
        Ok(())
    }

    /// Restore the previous installation if integration failed.
    pub fn rollback(mut self) -> Result<()> {
        self.finished = true;
        self.rollback_inner()
    }

    fn rollback_inner(&self) -> Result<()> {
        if self.install_dir.exists() {
            fs::remove_dir_all(&self.install_dir).with_context(|| {
                format!(
                    "Cannot remove failed install {}",
                    self.install_dir.display()
                )
            })?;
        }
        if self.had_install && self.backup_dir.exists() {
            fs::rename(&self.backup_dir, &self.install_dir).with_context(|| {
                format!(
                    "Cannot restore backup {} to {}",
                    self.backup_dir.display(),
                    self.install_dir.display()
                )
            })?;
        }
        Ok(())
    }
}

impl Drop for SwapGuard {
    fn drop(&mut self) {
        if !self.finished {
            let _ = self.rollback_inner();
        }
    }
}

/// Remove a leftover staging folder, if any.
pub fn cleanup_staging(staging_dir: &Path) {
    if staging_dir.exists() {
        let _ = fs::remove_dir_all(staging_dir);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};
    static COUNTER: AtomicU64 = AtomicU64::new(0);

    fn temp_dir(name: &str) -> PathBuf {
        let n = COUNTER.fetch_add(1, Ordering::SeqCst);
        let path = std::env::temp_dir().join(format!("velox-swap-{name}-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn swap_and_commit_replaces_install() {
        let root = temp_dir("commit");
        let install = root.join("app");
        let staging = root.join("app.staging");
        fs::create_dir_all(&install).unwrap();
        fs::create_dir_all(&staging).unwrap();
        fs::write(install.join("marker"), "old").unwrap();
        fs::write(staging.join("marker"), "new").unwrap();

        let guard = SwapGuard::begin(&install, &staging).unwrap();
        assert_eq!(fs::read_to_string(install.join("marker")).unwrap(), "new");
        assert!(paths::backup_for(&install).exists());
        guard.commit().unwrap();
        assert!(!paths::backup_for(&install).exists());
        assert_eq!(fs::read_to_string(install.join("marker")).unwrap(), "new");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rollback_restores_previous_install() {
        let root = temp_dir("rollback");
        let install = root.join("app");
        let staging = root.join("app.staging");
        fs::create_dir_all(&install).unwrap();
        fs::create_dir_all(&staging).unwrap();
        fs::write(install.join("marker"), "old").unwrap();
        fs::write(staging.join("marker"), "new").unwrap();

        let guard = SwapGuard::begin(&install, &staging).unwrap();
        guard.rollback().unwrap();
        assert_eq!(fs::read_to_string(install.join("marker")).unwrap(), "old");
        assert!(!paths::backup_for(&install).exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn dropping_guard_without_commit_rolls_back() {
        let root = temp_dir("drop");
        let install = root.join("app");
        let staging = root.join("app.staging");
        fs::create_dir_all(&install).unwrap();
        fs::create_dir_all(&staging).unwrap();
        fs::write(install.join("marker"), "old").unwrap();
        fs::write(staging.join("marker"), "new").unwrap();

        {
            let _guard = SwapGuard::begin(&install, &staging).unwrap();
        }
        assert_eq!(fs::read_to_string(install.join("marker")).unwrap(), "old");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn failed_second_rename_restores_install() {
        let root = temp_dir("fail");
        let install = root.join("app");
        let missing_staging = root.join("does-not-exist");
        fs::create_dir_all(&install).unwrap();
        fs::write(install.join("marker"), "old").unwrap();

        assert!(SwapGuard::begin(&install, &missing_staging).is_err());
        assert_eq!(fs::read_to_string(install.join("marker")).unwrap(), "old");
        assert!(!paths::backup_for(&install).exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn fresh_install_without_previous_directory() {
        let root = temp_dir("fresh");
        let install = root.join("app");
        let staging = root.join("app.staging");
        fs::create_dir_all(&staging).unwrap();
        fs::write(staging.join("marker"), "new").unwrap();

        let guard = SwapGuard::begin(&install, &staging).unwrap();
        guard.commit().unwrap();
        assert_eq!(fs::read_to_string(install.join("marker")).unwrap(), "new");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn recovers_orphan_backup() {
        let root = temp_dir("orphan");
        let install = root.join("app");
        let backup = paths::backup_for(&install);
        fs::create_dir_all(&backup).unwrap();
        fs::write(backup.join("marker"), "old").unwrap();

        assert!(recover_orphan(&install).unwrap());
        assert_eq!(fs::read_to_string(install.join("marker")).unwrap(), "old");
        assert!(!backup.exists());

        // Both exist: backup is stale and removed.
        fs::create_dir_all(&backup).unwrap();
        assert!(!recover_orphan(&install).unwrap());
        assert!(!backup.exists());
        let _ = fs::remove_dir_all(&root);
    }
}
