use anyhow::{anyhow, bail, Context, Result};
use base64::engine::general_purpose::STANDARD;
use base64::Engine as _;
use minisign_verify::{PublicKey, Signature};
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::{BufReader, Read};
use std::path::Path;

use crate::consts::PUBKEY;

/// Decode a public key embedded like the contents of a Tauri `.key.pub` file
/// (base64 of the two-line minisign public key) or a bare base64 key body.
pub fn decode_public_key(pubkey_b64: &str) -> Result<PublicKey> {
    let trimmed = pubkey_b64.trim();
    if trimmed.is_empty() || trimmed.contains("REPLACE_WITH") {
        bail!("Signing public key is not configured");
    }
    let text = match STANDARD.decode(trimmed) {
        Ok(bytes) => String::from_utf8(bytes).context("Public key is not valid UTF-8")?,
        Err(_) => trimmed.to_string(),
    };
    let key_line = text
        .lines()
        .map(str::trim)
        .find(|line| line.starts_with("RWQ") || line.starts_with("RWS"))
        .ok_or_else(|| anyhow!("Public key format is invalid"))?;
    PublicKey::from_base64(key_line).map_err(|e| anyhow!("Invalid public key: {e}"))
}

/// Verify a minisign signature over `data`.
///
/// `signature_b64` is the base64 content of the `.sig` file produced by `tauri signer sign`.
pub fn verify_signature_with(pubkey_b64: &str, data: &[u8], signature_b64: &str) -> Result<()> {
    let public_key = decode_public_key(pubkey_b64)?;
    let raw = STANDARD
        .decode(signature_b64.trim())
        .context("Signature file is not valid base64")?;
    let text = String::from_utf8(raw).context("Signature content is not valid UTF-8")?;
    let signature = Signature::decode(&text).map_err(|e| anyhow!("Invalid signature: {e}"))?;
    public_key
        .verify(data, &signature, false)
        .map_err(|e| anyhow!("Signature verification failed: {e}"))
}

pub fn verify_manifest_signature(data: &[u8], signature_b64: &str) -> Result<()> {
    verify_signature_with(PUBKEY, data, signature_b64)
}

pub fn sha256_file(path: &Path) -> Result<String> {
    let file = File::open(path).with_context(|| format!("Cannot open {}", path.display()))?;
    let mut reader = BufReader::new(file);
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = reader.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hex::encode(hasher.finalize()))
}

pub fn verify_file_hash(path: &Path, expected_sha256: &str) -> Result<()> {
    let actual = sha256_file(path)?;
    if !actual.eq_ignore_ascii_case(expected_sha256) {
        bail!(
            "SHA256 mismatch: expected {}, got {}",
            expected_sha256,
            actual
        );
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEST_PUBKEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEQ4RDkzQUEwQzY2NjM1M0IKUldRN05XYkdvRHJaMkJkMnZqK3dhS1U3ZVQwQVhteTk2dDQzSHZ4RENETDBkd0gydm1RU1o3Q1gK";
    const FIXTURE_DATA: &[u8] = br#"{"version":"0.2.0","pub_date":"2026-12-20T15:00:00Z","notes":"test","platforms":{}}"#;
    const FIXTURE_SIG: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVRN05XYkdvRHJaMkIwK1dxanFLdEVEc2d2TWJWQTdMSDJuQ3lNWDZHUWc5VDdSM3JpeTZ3T0RXQnp4UklRSXhMV2JIOEVISWl5K0xXUzc2a1dPa1E0Vjh1RnlxTWRNd3drPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3NjQ3ODQ4CWZpbGU6bWFuaWZlc3QtZml4dHVyZS5qc29uClZJS0RwbTZiTVFHOXJDTDlJMG53MmhWUEhXSkFaQnh2MnpNVWJlOWFkajczYzZhMFNVczVFaDU3MWlmNDA4TWFvajJtdlV5VzdBY0QzaDN4M25uT0JnPT0K";

    #[test]
    fn valid_signature_is_accepted() {
        verify_signature_with(TEST_PUBKEY, FIXTURE_DATA, FIXTURE_SIG).unwrap();
    }

    #[test]
    fn wrong_signature_is_rejected() {
        let mut tampered = FIXTURE_DATA.to_vec();
        tampered[1] = b'!';
        assert!(verify_signature_with(TEST_PUBKEY, &tampered, FIXTURE_SIG).is_err());
        assert!(verify_signature_with(TEST_PUBKEY, FIXTURE_DATA, "not-base64").is_err());
        assert!(verify_manifest_signature(FIXTURE_DATA, FIXTURE_SIG).is_err());
    }

    #[test]
    fn hash_verification_detects_mismatch() {
        let dir = std::env::temp_dir().join(format!("velox-verify-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("payload.bin");
        std::fs::write(&file, b"hello").unwrap();

        let expected = {
            let mut hasher = Sha256::new();
            hasher.update(b"hello");
            hex::encode(hasher.finalize())
        };
        verify_file_hash(&file, &expected).unwrap();
        assert!(verify_file_hash(&file, &"0".repeat(64)).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
