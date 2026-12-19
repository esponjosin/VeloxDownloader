use anyhow::Result;
use std::path::Path;

#[cfg(target_os = "windows")]
pub mod windows;
#[cfg(target_os = "linux")]
pub mod linux;

pub fn check_runtime_dependencies() -> Result<()> {
    #[cfg(target_os = "linux")]
    {
        linux::check_runtime_dependencies()
    }
    #[cfg(not(target_os = "linux"))]
    {
        Ok(())
    }
}

pub fn integrate(
    install_dir: &Path,
    app_exe: &Path,
    version: &str,
    desktop_shortcut: bool,
) -> Result<()> {
    #[cfg(target_os = "windows")]
    {
        windows::integrate(install_dir, app_exe, version, desktop_shortcut)
    }
    #[cfg(target_os = "linux")]
    {
        linux::integrate(install_dir, app_exe, version, desktop_shortcut)
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = (install_dir, app_exe, version, desktop_shortcut);
        Ok(())
    }
}

pub fn unintegrate(install_dir: &Path) -> Result<()> {
    #[cfg(target_os = "windows")]
    {
        windows::unintegrate(install_dir)
    }
    #[cfg(target_os = "linux")]
    {
        linux::unintegrate(install_dir)
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = install_dir;
        Ok(())
    }
}

pub fn desktop_shortcut_exists() -> bool {
    #[cfg(target_os = "windows")]
    {
        windows::desktop_shortcut_exists()
    }
    #[cfg(target_os = "linux")]
    {
        linux::desktop_shortcut_exists()
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        false
    }
}

pub fn launch_app(app_exe: &Path) -> Result<()> {
    use anyhow::Context;
    let mut command = std::process::Command::new(app_exe);
    if let Some(parent) = app_exe.parent() {
        command.current_dir(parent);
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        command.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }
    command
        .spawn()
        .with_context(|| format!("Cannot launch {}", app_exe.display()))?;
    Ok(())
}
