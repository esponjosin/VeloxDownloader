use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};

use crate::events::Reporter;

fn normalize_path(path: &Path) -> String {
    let raw = path.to_string_lossy().to_string();
    if cfg!(target_os = "windows") {
        let mut value = raw.replace('/', "\\");
        if let Some(stripped) = value.strip_prefix(r"\\?\") {
            value = stripped.to_string();
        }
        value.trim_end_matches('\\').to_lowercase()
    } else {
        raw.trim_end_matches('/').to_string()
    }
}

pub fn find_processes_in_dir(dir: &Path) -> Vec<u32> {
    let target = normalize_path(dir);
    if target.is_empty() {
        return Vec::new();
    }
    let separator = if cfg!(target_os = "windows") { '\\' } else { '/' };
    let prefix = format!("{target}{separator}");
    let current_pid = std::process::id();

    let mut system = match System::new() {
        Ok(system) => system,
        Err(_) => return Vec::new(),
    };
    system.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing().with_exe(sysinfo::UpdateKind::Always),
    );

    system
        .processes()
        .iter()
        .filter_map(|(pid, process)| {
            if pid.as_u32() == current_pid {
                return None;
            }
            let exe = process.exe()?;
            let exe = normalize_path(exe);
            if exe == target || exe.starts_with(&prefix) {
                Some(pid.as_u32())
            } else {
                None
            }
        })
        .collect()
}

pub fn is_pid_running(pid: u32) -> bool {
    let mut system = match System::new() {
        Ok(system) => system,
        Err(_) => return false,
    };
    let target = Pid::from_u32(pid);
    system.refresh_processes_specifics(
        ProcessesToUpdate::Some(&[target]),
        true,
        ProcessRefreshKind::nothing(),
    );
    system.process(target).is_some()
}

pub async fn wait_pid_exit(pid: u32, timeout: Duration) -> bool {
    let start = Instant::now();
    while start.elapsed() < timeout {
        if !is_pid_running(pid) {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(150)).await;
    }
    !is_pid_running(pid)
}

fn request_graceful_exit(pid: u32) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = std::process::Command::new("taskkill")
            .args(["/PID", &pid.to_string()])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }
    #[cfg(unix)]
    {
        unsafe {
            libc::kill(pid as libc::pid_t, libc::SIGTERM);
        }
    }
}

fn force_kill(pid: u32) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = std::process::Command::new("taskkill")
            .args(["/F", "/PID", &pid.to_string()])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }
    #[cfg(unix)]
    {
        unsafe {
            libc::kill(pid as libc::pid_t, libc::SIGKILL);
        }
    }
}

pub async fn kill_pid(pid: u32, reporter: &Reporter) {
    if pid == 0 || pid == std::process::id() || !is_pid_running(pid) {
        return;
    }
    reporter.log(format!("Closing process {pid}"));
    request_graceful_exit(pid);
    if wait_pid_exit(pid, Duration::from_secs(3)).await {
        return;
    }
    reporter.log(format!("Process {pid} did not exit, forcing"));
    force_kill(pid);
    let _ = wait_pid_exit(pid, Duration::from_secs(3)).await;
}

/// Close all processes whose executable is inside `dir`.
pub async fn kill_processes_in_dir(dir: &Path, reporter: &Reporter) -> Vec<u32> {
    let pids = find_processes_in_dir(dir);
    for pid in &pids {
        kill_pid(*pid, reporter).await;
    }
    pids
}

pub fn path_is_inside(child: &Path, parent: &Path) -> bool {
    let child = std::fs::canonicalize(child).unwrap_or_else(|_| PathBuf::from(child));
    let parent = std::fs::canonicalize(parent).unwrap_or_else(|_| PathBuf::from(parent));
    normalize_path(&child) == normalize_path(&parent)
        || normalize_path(&child).starts_with(&format!("{}{}", normalize_path(&parent), if cfg!(target_os = "windows") { '\\' } else { '/' }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_and_compares_paths() {
        let root = std::env::temp_dir().join(format!("velox-proc-{}", std::process::id()));
        let sub = root.join("sub");
        std::fs::create_dir_all(&sub).unwrap();
        let file = sub.join("file.txt");
        std::fs::write(&file, b"x").unwrap();
        assert!(path_is_inside(&file, &root));
        assert!(path_is_inside(&sub, &root));
        assert!(!path_is_inside(&root, &sub));
        let _ = std::fs::remove_dir_all(&root);
    }
}
