use serde_json::{json, Value};
use std::io;
use std::path::{Path, PathBuf};

pub const NATIVE_HOST_NAME: &str = "com.velox.downloader";
const V1_EXTENSION_ID: &str = "denchmdangcaaghjoffnpincbhbfgjmk";
const V2_EXTENSION_ID: &str = "cbfpdonghfmphhkgeffddlkglkkgjen";
const FIREFOX_EXTENSIONS: [&str; 1] = ["velox@downloader.esponjosin"];

fn chrome_origins() -> Vec<String> {
    vec![
        format!("chrome-extension://{V1_EXTENSION_ID}/"),
        format!("chrome-extension://{V2_EXTENSION_ID}/"),
        format!("chrome-extension://kbdkkflcgmgmcchhdcbkpphhmdobnpim/"),
    ]
}

fn merged_manifest(app_exe: &Path) -> Value {
    json!({
        "name": NATIVE_HOST_NAME,
        "description": "VeloxDownloader Native Messaging Host",
        "path": app_exe.to_string_lossy(),
        "type": "stdio",
        "allowed_origins": chrome_origins(),
        "allowed_extensions": FIREFOX_EXTENSIONS,
    })
}

#[cfg(target_os = "linux")]
fn chrome_manifest(app_exe: &Path) -> Value {
    json!({
        "name": NATIVE_HOST_NAME,
        "description": "VeloxDownloader Native Messaging Host",
        "path": app_exe.to_string_lossy(),
        "type": "stdio",
        "allowed_origins": chrome_origins(),
    })
}

#[cfg(target_os = "linux")]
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
pub fn register_for(app_exe: &Path) -> io::Result<()> {
    let app_dir = config_dir()?;
    std::fs::create_dir_all(&app_dir)?;
    let json_path = app_dir.join("com.velox.downloader-host.json");
    std::fs::write(&json_path, serde_json::to_string_pretty(&merged_manifest(app_exe))?)?;

    let json_path_str = json_path.to_string_lossy().to_string();
    for browser in ["Google\\Chrome", "Mozilla", "Microsoft\\Edge"] {
        let _ = std::process::Command::new("reg")
            .args([
                "add",
                &format!("HKCU\\Software\\{}\\NativeMessagingHosts\\{NATIVE_HOST_NAME}", browser),
                "/ve",
                "/d",
                &json_path_str,
                "/f",
            ])
            .output();
    }
    log::info!("Registered native messaging host at {}", json_path_str);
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
    for browser in ["Google\\Chrome", "Mozilla", "Microsoft\\Edge"] {
        let _ = std::process::Command::new("reg")
            .args([
                "delete",
                &format!("HKCU\\Software\\{}\\NativeMessagingHosts\\{NATIVE_HOST_NAME}", browser),
                "/f",
            ])
            .output();
    }
    if let Ok(app_dir) = config_dir() {
        let _ = std::fs::remove_file(app_dir.join("com.velox.downloader-host.json"));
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
    let manifest_path = config_dir()
        .map(|d| d.join("com.velox.downloader-host.json"))
        .unwrap_or_else(|_| PathBuf::from("com.velox.downloader-host.json"));
    output.push_str(&format!("Manifest path: {}\n", manifest_path.display()));
    output.push_str(&format!("Manifest exists: {}\n", manifest_path.exists()));
    if manifest_path.exists() {
        if let Ok(content) = std::fs::read_to_string(&manifest_path) {
            output.push_str(&format!("Manifest content:\n{content}\n"));
        }
    }

    #[cfg(target_os = "windows")]
    {
        for browser in ["Google\\Chrome", "Mozilla", "Microsoft\\Edge"] {
            let result = std::process::Command::new("reg")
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
