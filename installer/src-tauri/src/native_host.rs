use anyhow::Result;
use serde_json::{json, Value};
use std::path::Path;

use crate::consts::{
    NATIVE_HOST_FIREFOX_IDS, NATIVE_HOST_NAME, V1_EXTENSION_ID, V2_EXTENSION_ID, V3_EXTENSION_ID,
};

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
        "allowed_extensions": NATIVE_HOST_FIREFOX_IDS,
    })
}

#[cfg(target_os = "windows")]
pub fn register_for(app_exe: &Path) -> Result<()> {
    use std::fs;
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let dir = crate::paths::config_dir();
    fs::create_dir_all(&dir)?;

    // Firefox rejects manifests that contain "allowed_origins", while Chromium
    // browsers reject "allowed_extensions". Keep one manifest per browser family.
    // Both browsers expect the file to be named after the host, so each family
    // gets its own folder.
    let chrome_dir = dir.join("chrome");
    let firefox_dir = dir.join("firefox");
    fs::create_dir_all(&chrome_dir)?;
    fs::create_dir_all(&firefox_dir)?;
    let chrome_path = chrome_dir.join(format!("{NATIVE_HOST_NAME}.json"));
    let firefox_path = firefox_dir.join(format!("{NATIVE_HOST_NAME}.json"));
    fs::write(
        &chrome_path,
        serde_json::to_string_pretty(&chrome_manifest(app_exe))?,
    )?;
    fs::write(
        &firefox_path,
        serde_json::to_string_pretty(&firefox_manifest(app_exe))?,
    )?;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    for browser in ["Google\\Chrome", "Microsoft\\Edge"] {
        let subkey = format!("Software\\{browser}\\NativeMessagingHosts\\{NATIVE_HOST_NAME}");
        let (key, _) = hkcu.create_subkey(&subkey)?;
        key.set_value("", &chrome_path.to_string_lossy().to_string())?;
    }
    let (key, _) = hkcu.create_subkey(&format!(
        "Software\\Mozilla\\NativeMessagingHosts\\{NATIVE_HOST_NAME}"
    ))?;
    key.set_value("", &firefox_path.to_string_lossy().to_string())?;
    Ok(())
}

#[cfg(target_os = "linux")]
pub fn register_for(app_exe: &Path) -> Result<()> {
    use std::fs;

    let config_root = dirs::config_dir().unwrap_or_else(|| std::path::PathBuf::from("."));
    let chrome_json = serde_json::to_string_pretty(&chrome_manifest(app_exe))?;
    let firefox_json = serde_json::to_string_pretty(&firefox_manifest(app_exe))?;

    let chrome_dirs = [
        "google-chrome",
        "chromium",
        "microsoft-edge",
        "BraveSoftware/Brave-Browser",
    ];
    for browser in chrome_dirs {
        let dir = config_root.join(browser).join("NativeMessagingHosts");
        fs::create_dir_all(&dir)?;
        fs::write(dir.join(format!("{NATIVE_HOST_NAME}.json")), &chrome_json)?;
    }

    let firefox_dir = dirs::home_dir()
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join(".mozilla")
        .join("native-messaging-hosts");
    fs::create_dir_all(&firefox_dir)?;
    fs::write(
        firefox_dir.join(format!("{NATIVE_HOST_NAME}.json")),
        firefox_json,
    )?;
    Ok(())
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
pub fn register_for(_app_exe: &Path) -> Result<()> {
    Ok(())
}

#[cfg(target_os = "windows")]
pub fn unregister() -> Result<()> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    for browser in ["Google\\Chrome", "Microsoft\\Edge", "Mozilla"] {
        let subkey = format!("Software\\{browser}\\NativeMessagingHosts\\{NATIVE_HOST_NAME}");
        let _ = hkcu.delete_subkey_all(&subkey);
    }
    let dir = crate::paths::config_dir();
    for file in [
        dir.join("chrome").join(format!("{NATIVE_HOST_NAME}.json")),
        dir.join("firefox").join(format!("{NATIVE_HOST_NAME}.json")),
        // Manifests written by older versions.
        dir.join("com.velox.downloader-host.json"),
        dir.join("com.velox.downloader-firefox.json"),
    ] {
        if file.exists() {
            let _ = std::fs::remove_file(file);
        }
    }
    let _ = std::fs::remove_dir(dir.join("chrome"));
    let _ = std::fs::remove_dir(dir.join("firefox"));
    Ok(())
}

#[cfg(target_os = "linux")]
pub fn unregister() -> Result<()> {
    let config_root = dirs::config_dir().unwrap_or_else(|| std::path::PathBuf::from("."));
    for browser in [
        "google-chrome",
        "chromium",
        "microsoft-edge",
        "BraveSoftware/Brave-Browser",
    ] {
        let file = config_root
            .join(browser)
            .join("NativeMessagingHosts")
            .join(format!("{NATIVE_HOST_NAME}.json"));
        let _ = std::fs::remove_file(file);
    }
    let firefox_file = dirs::home_dir()
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join(".mozilla")
        .join("native-messaging-hosts")
        .join(format!("{NATIVE_HOST_NAME}.json"));
    let _ = std::fs::remove_file(firefox_file);
    Ok(())
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
pub fn unregister() -> Result<()> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manifests_are_browser_specific() {
        let exe = Path::new("/opt/velox-downloader");
        let chrome = chrome_manifest(exe);
        assert_eq!(chrome["name"], NATIVE_HOST_NAME);
        assert!(chrome["allowed_origins"].as_array().unwrap().len() == 3);
        assert!(chrome.get("allowed_extensions").is_none());

        let firefox = firefox_manifest(exe);
        assert_eq!(firefox["name"], NATIVE_HOST_NAME);
        assert_eq!(firefox["allowed_extensions"].as_array().unwrap().len(), 1);
        assert!(firefox.get("allowed_origins").is_none());
    }
}
