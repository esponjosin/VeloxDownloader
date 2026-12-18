# Velox Downloader - Release Process

## Overview

This document describes how to build, sign, and release Velox Downloader for GitHub, including auto-update support.

## What gets built

| Target | Output | Location |
|--------|--------|----------|
| **Windows NSIS Installer** | `VeloxDownloader_x.x.x_x64-setup.exe` | `release/installers/` |
| **Windows MSI Installer** | `VeloxDownloader_x.x.x_x64_en-US.msi` | `release/installers/` |
| **Chrome Extension** | `chrome-extension.zip` | `release/` |
| **Firefox Extension** | `firefox-extension.zip` | `release/` |

## Local build

From repo root:

```powershell
# Build everything (Tauri + extensions)
powershell -ExecutionPolicy Bypass -File build-release.ps1

# Skip Tauri (extensions only)
powershell -ExecutionPolicy Bypass -File build-release.ps1 -SkipTauri

# Skip extensions (Tauri only)
powershell -ExecutionPolicy Bypass -File build-release.ps1 -SkipExtensions
```

## GitHub Actions

The workflow `.github/workflows/release.yml` runs automatically:

- **On push to tags matching `v*`**: Builds Windows installers + extensions, creates a GitHub Release
- **On `workflow_dispatch`**: Manual trigger with optional tag input

### Secrets required

None required for basic builds. For **auto-update signing** (recommended), you need:

1. Generate a minisign key pair:
   ```bash
   cargo tauri signer
   # or install tauri CLI and run: tauri signer
   ```

2. Add the **public key** to `app/src-tauri/tauri.conf.json`:
   ```json
   "plugins": {
     "updater": {
       "pubkey": "YOUR_PUBLIC_KEY_HERE"
     }
   }
   ```

3. Add the **private key** as a GitHub secret named `TAURI_UPDATER_PRIVATE_KEY`

4. Update `.github/workflows/release.yml` to sign artifacts using the `tauri-signer` action.

## Auto-update

The app checks for updates via GitHub Releases API:
- Endpoint: `https://api.github.com/repos/esponjosin/velox-downloader/releases/latest`
- Command: `download_and_install_update` (Tauri command)
- Tray menu: "Buscar actualizaciones"

When a new release is published on GitHub, users can click "Buscar actualizaciones" in the tray menu to download and install the new version.

## Version sync

Keep versions in sync across these files:

- `app/src-tauri/Cargo.toml` → `version = "0.1.0"`
- `app/package.json` → `version`
- `extension-v2/package.json` → `version`
- `extension-v2/manifest.json` → `version`

Use a git tag like `v0.1.0` to trigger the release workflow.

## Native Messaging Host

The Rust app auto-registers the native messaging host on first run:
- Writes host JSON to `%APPDATA%\velox-downloader\com.velox.downloader-host.json`
- Sets registry keys for Chrome, Firefox, Edge
- Uses the installed `.exe` path (not dev path)

**Do not ship** `extension-v2/native-messaging-host.json` — it contains a hardcoded dev path.

## Tray menu

The tray context menu includes:

- **Ocultar / Mostrar** — Toggle main window visibility
- **Abrir Velox** — Open main window
- **Configuración** — Open settings panel
- **Buscar actualizaciones** — Check for app updates
- **Salir** — Quit application

## Icons

- `app/src-tauri/icons/icon.ico` — Windows executable icon
- `app/src-tauri/icons/icon.icns` — macOS icon
- `app/src-tauri/icons/32x32.png`, `128x128.png` — Web/frontend icons

Replace these files to change the app icon everywhere (taskbar, executable, tray).