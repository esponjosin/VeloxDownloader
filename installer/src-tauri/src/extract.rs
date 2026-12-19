use anyhow::{bail, Context, Result};
use std::fs::{self, File};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use crate::consts::{MAX_EXTRACT_BYTES, MAX_EXTRACT_ENTRIES};

#[derive(Debug, Default)]
pub struct ExtractStats {
    pub files: u64,
    pub dirs: u64,
    pub bytes: u64,
}

/// Safely extract a `tar.zst` archive into `dest`.
///
/// Rejects absolute paths, `..` components, escaping symlinks/hardlinks and
/// special file types. Enforces limits on entry count and total uncompressed size.
pub fn extract_tar_zst(src: &Path, dest: &Path, cancel: Option<&AtomicBool>) -> Result<ExtractStats> {
    fs::create_dir_all(dest).with_context(|| format!("Cannot create {}", dest.display()))?;
    let dest_canonical = fs::canonicalize(dest)?;
    let file = File::open(src).with_context(|| format!("Cannot open archive {}", src.display()))?;
    let decoder = zstd::stream::read::Decoder::new(file).context("Invalid zstd archive")?;
    let mut archive = tar::Archive::new(decoder);
    let mut stats = ExtractStats::default();
    let mut entries_count: usize = 0;

    for entry in archive.entries().context("Invalid tar archive")? {
        if let Some(flag) = cancel {
            if flag.load(Ordering::SeqCst) {
                bail!("cancelled");
            }
        }
        let mut entry = entry.context("Invalid tar entry")?;
        entries_count += 1;
        if entries_count > MAX_EXTRACT_ENTRIES {
            bail!("Archive has too many entries");
        }

        let entry_type = entry.header().entry_type();
        let allowed = entry_type.is_file()
            || entry_type.is_dir()
            || entry_type.is_symlink()
            || entry_type.is_hard_link();
        if !allowed {
            bail!("Archive contains unsupported entry type: {entry_type:?}");
        }

        let entry_path = entry.path().context("Invalid entry path")?.into_owned();
        validate_archive_path(&entry_path)?;

        if entry_type.is_symlink() || entry_type.is_hard_link() {
            let link = entry
                .link_name()
                .context("Invalid link name")?
                .ok_or_else(|| anyhow::anyhow!("Link entry without target: {}", entry_path.display()))?;
            validate_link_target(&entry_path, &link, entry_type.is_hard_link())?;
        }

        let size = entry.header().size().unwrap_or(0);
        stats.bytes = stats
            .bytes
            .checked_add(size)
            .ok_or_else(|| anyhow::anyhow!("Archive size overflow"))?;
        if stats.bytes > MAX_EXTRACT_BYTES {
            bail!("Archive exceeds the maximum uncompressed size");
        }

        entry
            .unpack_in(&dest_canonical)
            .with_context(|| format!("Failed to extract {}", entry_path.display()))?;

        let unpacked_path = dest_canonical.join(&entry_path);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(mode) = entry.header().mode() {
                if entry_type.is_file() || entry_type.is_dir() {
                    let _ = fs::set_permissions(&unpacked_path, fs::Permissions::from_mode(mode & 0o777));
                }
            }
        }
        let _ = unpacked_path;

        if entry_type.is_file() {
            stats.files += 1;
        } else if entry_type.is_dir() {
            stats.dirs += 1;
        }
    }

    Ok(stats)
}

fn validate_archive_path(path: &Path) -> Result<()> {
    if path.as_os_str().is_empty() {
        bail!("Archive contains an empty path");
    }
    if path.is_absolute() {
        bail!("Archive contains an absolute path: {}", path.display());
    }
    let mut has_normal = false;
    for component in path.components() {
        match component {
            Component::Normal(_) => has_normal = true,
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                bail!("Archive contains an unsafe path: {}", path.display());
            }
        }
    }
    if !has_normal {
        bail!("Archive contains an invalid path: {}", path.display());
    }
    Ok(())
}

/// Validate a symlink or hard link target so it cannot escape the destination.
fn validate_link_target(entry_path: &Path, link: &Path, is_hard_link: bool) -> Result<()> {
    if link.is_absolute() {
        bail!("Archive link points to an absolute path: {}", link.display());
    }

    let mut depth: isize = if is_hard_link {
        0
    } else {
        entry_path
            .parent()
            .map(|parent| {
                parent
                    .components()
                    .filter(|c| matches!(c, Component::Normal(_)))
                    .count() as isize
            })
            .unwrap_or(0)
    };

    for component in link.components() {
        match component {
            Component::Normal(_) => depth += 1,
            Component::CurDir => {}
            Component::ParentDir => {
                depth -= 1;
                if depth < 0 {
                    bail!(
                        "Archive link escapes destination: {} -> {}",
                        entry_path.display(),
                        link.display()
                    );
                }
            }
            Component::RootDir | Component::Prefix(_) => {
                bail!("Archive link has an absolute target: {}", link.display());
            }
        }
    }
    Ok(())
}

/// Resolve a relative archive path and check it stays inside `base`.
#[allow(dead_code)]
pub fn is_within(base: &Path, candidate: &Path) -> bool {
    let base = base.canonicalize().unwrap_or_else(|_| normalize(base));
    let candidate = candidate.canonicalize().unwrap_or_else(|_| normalize(candidate));
    candidate.starts_with(&base)
}

fn normalize(path: &Path) -> PathBuf {
    let mut result = PathBuf::new();
    for component in path.components() {
        match component {
            Component::ParentDir => {
                result.pop();
            }
            Component::CurDir => {}
            other => result.push(other.as_os_str()),
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::consts::MAX_EXTRACT_ENTRIES;
    use std::io::Cursor;
    use tar::{Builder, EntryType, Header};

    fn raw_entry(builder: &mut Builder<Vec<u8>>, name: &[u8], data: &[u8], kind: EntryType, link: Option<&[u8]>) {
        let mut header = Header::new_gnu();
        {
            let gnu = header.as_gnu_mut().unwrap();
            let len = name.len().min(gnu.name.len());
            gnu.name[..len].copy_from_slice(&name[..len]);
            if let Some(link) = link {
                let len = link.len().min(gnu.linkname.len());
                gnu.linkname[..len].copy_from_slice(&link[..len]);
            }
        }
        header.set_entry_type(kind);
        header.set_size(data.len() as u64);
        header.set_mode(if kind.is_dir() { 0o755 } else { 0o644 });
        header.set_cksum();
        builder.append(&header, data).unwrap();
    }

    fn archive(entries: impl FnOnce(&mut Builder<Vec<u8>>)) -> Vec<u8> {
        let mut builder = Builder::new(Vec::new());
        entries(&mut builder);
        let tar_bytes = builder.into_inner().unwrap();
        zstd::stream::encode_all(Cursor::new(tar_bytes), 3).unwrap()
    }

    fn extract(archive_bytes: &[u8]) -> (tempdir::TempDir, Result<ExtractStats>) {
        let dir = tempdir::TempDir::new("velox-extract");
        let archive_path = dir.path().join("pkg.tar.zst");
        fs::write(&archive_path, archive_bytes).unwrap();
        let dest = dir.path().join("out");
        let result = extract_tar_zst(&archive_path, &dest, None);
        (dir, result)
    }

    // Minimal temp dir helper to avoid an extra dev-dependency.
    mod tempdir {
        use std::path::{Path, PathBuf};
        use std::sync::atomic::{AtomicU64, Ordering};
        static COUNTER: AtomicU64 = AtomicU64::new(0);

        pub struct TempDir(PathBuf);
        impl TempDir {
            pub fn new(prefix: &str) -> Self {
                let n = COUNTER.fetch_add(1, Ordering::SeqCst);
                let path = std::env::temp_dir().join(format!(
                    "{prefix}-{}-{n}",
                    std::process::id()
                ));
                let _ = std::fs::remove_dir_all(&path);
                std::fs::create_dir_all(&path).unwrap();
                Self(path)
            }
            pub fn path(&self) -> &Path {
                &self.0
            }
        }
        impl Drop for TempDir {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }
    }

    #[test]
    fn extracts_valid_archive() {
        let bytes = archive(|b| {
            raw_entry(b, b"velox-downloader", b"binary", EntryType::Regular, None);
            raw_entry(b, b"resources/", b"", EntryType::Directory, None);
            raw_entry(b, b"resources/icon.png", b"png", EntryType::Regular, None);
        });
        let (dir, result) = extract(&bytes);
        let stats = result.unwrap();
        assert_eq!(stats.files, 2);
        assert_eq!(
            fs::read(dir.path().join("out").join("velox-downloader")).unwrap(),
            b"binary"
        );
        assert!(dir.path().join("out/resources/icon.png").exists());
    }

    #[test]
    fn rejects_parent_traversal() {
        let bytes = archive(|b| {
            raw_entry(b, b"../evil.txt", b"boom", EntryType::Regular, None);
        });
        let (dir, result) = extract(&bytes);
        assert!(result.is_err());
        assert!(!dir.path().parent().unwrap().join("evil.txt").exists());
    }

    #[test]
    fn rejects_absolute_paths() {
        let bytes = archive(|b| {
            raw_entry(b, b"/tmp/evil.txt", b"boom", EntryType::Regular, None);
        });
        let (_, result) = extract(&bytes);
        assert!(result.is_err());
    }

    #[test]
    fn rejects_escaping_symlink() {
        let bytes = archive(|b| {
            raw_entry(
                b,
                b"link",
                b"",
                EntryType::Symlink,
                Some(b"../../etc/passwd"),
            );
        });
        let (_, result) = extract(&bytes);
        assert!(result.is_err());
    }

    #[test]
    fn rejects_escaping_hardlink_and_special_files() {
        assert!(validate_link_target(
            Path::new("resources/link"),
            Path::new("icon.png"),
            false
        )
        .is_ok());
        assert!(validate_link_target(
            Path::new("resources/link"),
            Path::new("../other.png"),
            false
        )
        .is_ok());
        assert!(validate_link_target(
            Path::new("resources/link"),
            Path::new("../../outside.png"),
            false
        )
        .is_err());

        let hardlink_escape = archive(|b| {
            raw_entry(b, b"link", b"", EntryType::Link, Some(b"../../etc/passwd"));
        });
        let (_, result) = extract(&hardlink_escape);
        assert!(result.is_err());

        let special = archive(|b| {
            raw_entry(b, b"fifo", b"", EntryType::Fifo, None);
        });
        let (_, result) = extract(&special);
        assert!(result.is_err());
    }

    #[test]
    fn rejects_too_many_entries() {
        let bytes = archive(|b| {
            for i in 0..(MAX_EXTRACT_ENTRIES + 1) {
                raw_entry(
                    b,
                    format!("f{i}").as_bytes(),
                    b"",
                    EntryType::Regular,
                    None,
                );
            }
        });
        let (_, result) = extract(&bytes);
        assert!(result.is_err());
    }
}
