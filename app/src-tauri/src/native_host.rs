use serde_json::{json, Value};
use std::io;
use std::path::{Path, PathBuf};

pub const NATIVE_HOST_NAME: &str = "com.velox.downloader";
const V1_EXTENSION_ID: &str = "denchmdangcaaghjoffnpincbhbfgjmk";
const V2_EXTENSION_ID: &str = "cbfpdonghfmphhkgeffddlkglkkgjen";
const V3_EXTENSION_ID: &str = "kbdkkflcgmgmcchhdcbkpphhmdobnpim";
const FIREFOX_EXTENSIONS: [&str; 1] = ["velox@downloader.esponjosin"];

fn chrome_origins() -> Vec<String> {
    vec![
        format!("chrome-extension://{V1_EXTENSION_ID}/"),
        format!("chrome-extension://{V2_EXTENSION_ID}/"),
        format!("chrome-extension://{V3_EXTENSION_ID}/"),
    ]
}

fn chrome_manifest(app_exe: &Path) -> Value {
    json!({
        "name": NATIVE_HOST_NAME,
        "description": "VeloxDownloader Native Messaging Host",
        "path": app_exe.to_string_lossy(),
        "type": "stdio",
        "allowed_origins": chrome_origins(),
    })
}

fn firefox_manifest(app_exe: &Path) -> Value {
    json!({
        "name": NATIVE_HOST_NAME,
        "description": "VeloxDownloader Native Messaging Host",
        "path": app_exe.to_string_lossy(),
        "type": "stdio",
        "allowed_extensions": FIREFOX_EXTENSIONS,
    })
}

fn config_dir() -> io::Result<PathBuf> {
    dirs::config_dir()
        .map(|dir| dir.join("velox-downloader"))
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "AppData/Config folder not found"))
}

pub fn register_current_exe() -> io::Result<()> {
    let exe = std::env::current_exe()?;
    register_for(&exe)
}

#[cfg(target_os = "windows")]
fn hidden_command(program: &str) -> std::process::Command {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let mut command = std::process::Command::new(program);
    command.creation_flags(CREATE_NO_WINDOW);
    command
}

#[cfg(target_os = "windows")]
pub fn register_for(app_exe: &Path) -> io::Result<()> {
    let app_dir = config_dir()?;
    std::fs::create_dir_all(&app_dir)?;

    // Firefox rejects manifests that contain "allowed_origins", while Chromium
    // browsers reject "allowed_extensions". Keep one manifest per browser family.
    // Both browsers expect the file to be named after the host, so each family
    // gets its own folder.
    let chrome_dir = app_dir.join("chrome");
    let firefox_dir = app_dir.join("firefox");
    std::fs::create_dir_all(&chrome_dir)?;
    std::fs::create_dir_all(&firefox_dir)?;
    let chrome_path = chrome_dir.join(format!("{NATIVE_HOST_NAME}.json"));
    let firefox_path = firefox_dir.join(format!("{NATIVE_HOST_NAME}.json"));
    std::fs::write(
        &chrome_path,
        serde_json::to_string_pretty(&chrome_manifest(app_exe))?,
    )?;
    std::fs::write(
        &firefox_path,
        serde_json::to_string_pretty(&firefox_manifest(app_exe))?,
    )?;

    let register = |browser: &str, manifest: &Path| {
        let _ = hidden_command("reg")
            .arg("add")
            .arg(format!(
                "HKCU\\Software\\{}\\NativeMessagingHosts\\{NATIVE_HOST_NAME}",
                browser
            ))
            .arg("/ve")
            .arg("/d")
            .arg(manifest)
            .arg("/f")
            .output();
    };
    for browser in ["Google\\Chrome", "Microsoft\\Edge"] {
        register(browser, &chrome_path);
    }
    register("Mozilla", &firefox_path);

    log::info!(
        "Registered native messaging hosts at {} and {}",
        chrome_path.display(),
        firefox_path.display()
    );
    Ok(())
}

#[cfg(target_os = "linux")]
pub fn register_for(app_exe: &Path) -> io::Result<()> {
    let config_root = dirs::config_dir()
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "Config folder not found"))?;
    let chrome_json = serde_json::to_string_pretty(&chrome_manifest(app_exe))?;
    let firefox_json = serde_json::to_string_pretty(&firefox_manifest(app_exe))?;

    for browser in [
        "google-chrome",
        "chromium",
        "microsoft-edge",
        "BraveSoftware/Brave-Browser",
    ] {
        let dir = config_root.join(browser).join("NativeMessagingHosts");
        std::fs::create_dir_all(&dir)?;
        std::fs::write(dir.join(format!("{NATIVE_HOST_NAME}.json")), &chrome_json)?;
    }

    let home = dirs::home_dir()
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "Home folder not found"))?;
    let firefox_dir = home.join(".mozilla").join("native-messaging-hosts");
    std::fs::create_dir_all(&firefox_dir)?;
    std::fs::write(
        firefox_dir.join(format!("{NATIVE_HOST_NAME}.json")),
        firefox_json,
    )?;
    log::info!("Registered native messaging host for Linux browsers");
    Ok(())
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
pub fn register_for(_app_exe: &Path) -> io::Result<()> {
    Ok(())
}

#[cfg(target_os = "windows")]
pub fn unregister() -> io::Result<()> {
    for browser in ["Google\\Chrome", "Microsoft\\Edge", "Mozilla"] {
        let _ = hidden_command("reg")
            .args([
                "delete",
                &format!("HKCU\\Software\\{}\\NativeMessagingHosts\\{NATIVE_HOST_NAME}", browser),
                "/f",
            ])
            .output();
    }
    if let Ok(app_dir) = config_dir() {
        for file in [
            app_dir.join("chrome").join(format!("{NATIVE_HOST_NAME}.json")),
            app_dir.join("firefox").join(format!("{NATIVE_HOST_NAME}.json")),
            // Manifests written by older versions.
            app_dir.join("com.velox.downloader-host.json"),
            app_dir.join("com.velox.downloader-firefox.json"),
        ] {
            let _ = std::fs::remove_file(file);
        }
        let _ = std::fs::remove_dir(app_dir.join("chrome"));
        let _ = std::fs::remove_dir(app_dir.join("firefox"));
    }
    Ok(())
}

#[cfg(target_os = "linux")]
pub fn unregister() -> io::Result<()> {
    let config_root = dirs::config_dir()
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "Config folder not found"))?;
    for browser in [
        "google-chrome",
        "chromium",
        "microsoft-edge",
        "BraveSoftware/Brave-Browser",
    ] {
        let _ = std::fs::remove_file(
            config_root
                .join(browser)
                .join("NativeMessagingHosts")
                .join(format!("{NATIVE_HOST_NAME}.json")),
        );
    }
    if let Some(home) = dirs::home_dir() {
        let _ = std::fs::remove_file(
            home.join(".mozilla")
                .join("native-messaging-hosts")
                .join(format!("{NATIVE_HOST_NAME}.json")),
        );
    }
    Ok(())
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
pub fn unregister() -> io::Result<()> {
    Ok(())
}

pub fn check_status() -> String {
    let mut output = String::new();
    let app_dir = config_dir().unwrap_or_else(|_| PathBuf::from("."));
    for (label, browser) in [("Chrome/Edge", "chrome"), ("Firefox", "firefox")] {
        let manifest_path = app_dir
            .join(browser)
            .join(format!("{NATIVE_HOST_NAME}.json"));
        output.push_str(&format!("{label} manifest path: {}\n", manifest_path.display()));
        output.push_str(&format!("{label} manifest exists: {}\n", manifest_path.exists()));
        if manifest_path.exists() {
            if let Ok(content) = std::fs::read_to_string(&manifest_path) {
                output.push_str(&format!("{label} manifest content:\n{content}\n"));
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        for browser in ["Google\\Chrome", "Microsoft\\Edge", "Mozilla"] {
            let result = hidden_command("reg")
                .args([
                    "query",
                    &format!("HKCU\\Software\\{}\\NativeMessagingHosts\\{NATIVE_HOST_NAME}", browser),
                    "/ve",
                ])
                .output();
            match result {
                Ok(out) if out.status.success() => {
                    let stdout = String::from_utf8_lossy(&out.stdout);
                    output.push_str(&format!("Registry {browser}: {}\n", stdout.trim()));
                }
                _ => output.push_str(&format!("Registry {browser}: NOT REGISTERED\n")),
            }
        }
    }
    #[cfg(target_os = "linux")]
    {
        if let Some(config_root) = dirs::config_dir() {
            for browser in [
                "google-chrome",
                "chromium",
                "microsoft-edge",
                "BraveSoftware/Brave-Browser",
            ] {
                let path = config_root
                    .join(browser)
                    .join("NativeMessagingHosts")
                    .join(format!("{NATIVE_HOST_NAME}.json"));
                output.push_str(&format!("{browser}: {}\n", if path.exists() { "REGISTERED" } else { "NOT REGISTERED" }));
            }
        }
    }
    output
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manifests_are_browser_specific() {
        let exe = Path::new("/opt/velox-downloader");
        let chrome = chrome_manifest(exe);
        assert_eq!(chrome["allowed_origins"].as_array().unwrap().len(), 3);
        assert!(chrome.get("allowed_extensions").is_none());

        let firefox = firefox_manifest(exe);
        assert_eq!(firefox["allowed_extensions"].as_array().unwrap().len(), 1);
        assert!(firefox.get("allowed_origins").is_none());
    }
}
