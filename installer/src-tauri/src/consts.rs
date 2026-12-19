pub const DEFAULT_MANIFEST_URL: &str =
    "https://github.com/esponjosin/VeloxDownloader/releases/latest/download/manifest.json";

/// Base64-encoded minisign public key, identical in format to the output of
/// `tauri signer generate` (`<key>.key.pub`). Replace with the real key before release.
pub const PUBKEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDYyNjQzNkZCNDREODA1MkEKUldRcUJkaEUrelprWWx6aWl6N2VUQVpqbzJTYTV6VytISy8rbklLeGR3M1lJZmU2ZXd2djBrZGQK";

pub const V1_EXTENSION_ID: &str = "denchmdangcaaghjoffnpincbhbfgjmk";
pub const V2_EXTENSION_ID: &str = "cbfpdonghfmphhkgeffddlkglkkgjen";
pub const V3_EXTENSION_ID: &str = "kbdkkflcgmgmcchhdcbkpphhmdobnpim";

pub const NATIVE_HOST_NAME: &str = "com.velox.downloader";
pub const NATIVE_HOST_FIREFOX_IDS: [&str; 1] = ["velox@downloader.esponjosin"];

pub const MAX_EXTRACT_BYTES: u64 = 2 * 1024 * 1024 * 1024;
pub const MAX_EXTRACT_ENTRIES: usize = 20_000;

pub fn manifest_url() -> String {
    #[cfg(debug_assertions)]
    if let Ok(url) = std::env::var("VELOX_MANIFEST_URL") {
        if !url.trim().is_empty() {
            return url;
        }
    }
    DEFAULT_MANIFEST_URL.to_string()
}
