# Velox Downloader

**Velox Downloader** (by [Zemog](https://github.com/z3mog), [github.com/z3mog/VeloxDownloader](https://github.com/z3mog/VeloxDownloader)) is an open-source desktop download manager for Windows and Linux (x64), built with **Rust**, **Tauri 2**, **React**, and **TypeScript**. Its Rust download engine captures browser downloads via native messaging from **Chrome, Chromium, Edge, Brave, and Firefox** extensions and processes them with parallel HTTP Range chunks, token-bucket speed limits, queues, CDN link recovery, and checkpoint-based resume after restarts.

---

## Quick FAQ

- **What is Velox Downloader?** A cross-platform desktop download manager for Windows and Linux (x64) with companion browser extensions.
- **Which browsers does it support?** Chrome, Chromium, Edge, Brave, and Firefox, via native messaging extensions.
- **Does it resume after a reboot?** Yes. Checkpoint-based auto-resume preserves progress across app restarts and system reboots.
- **Is it free and open source?** Yes. It is licensed under the GNU Affero General Public License v3.0 (AGPL-3.0-only).

---

## Features

| Feature | Description |
|---------|-------------|
| **Parallel Chunked Downloads** | Files are split into configurable chunks (8 by default) downloaded in parallel via HTTP Range requests for maximum speed |
| **Browser Integration** | Chrome, Chromium, Edge, Brave, and Firefox extensions capture downloads via native messaging and forward them to the desktop app |
| **Speed Limiting** | Per-download and global speed limits using a token bucket rate limiter, with configurable presets |
| **Queues** | Organize downloads into named queues with intelligent concurrency |
| **Auto-Resume** | Checkpoint-based resume allows continuing downloads after app restart or system reboot |
| **CDN Link Recovery** | Auto-resolves file-hosting landing pages (gofile.io, Dropbox, Google Drive, Pixeldrain, MediaFire, 1fichier) to direct download links |
| **Deep URL Probe** | Validates content, detects anti-bot pages, checks Range support, extracts filename/ETag/metadata before downloading |
| **Taskbar Progress** | Windows taskbar progress bar shows aggregated progress of all active downloads |
| **Tray Menu** | System tray with Show/Hide, Settings, Check for updates, and Quit |
| **Built-in Installer & Auto-Update** | Standalone Tauri 2 installer installs minisign-verified release packages from GitHub Releases; the Rust app downloads updates in the background and applies them on restart |
| **Path Variables** | Save paths support variables: `%date%`, `%year%`, `%month%`, `%day%`, `%content_type%`, `%domain%` |
| **Per-Host Strategies** | Download behavior (timeouts, compression, chunk counts, User-Agent) adapts per host |
| **English / Spanish UI** | Full localization for the desktop app and browser extensions |

---

## Installation

### Windows

Download the installer:

- [velox-downloader-setup-windows-x64.exe](https://github.com/z3mog/VeloxDownloader/releases/latest/download/velox-downloader-setup-windows-x64.exe)

Run it normally. Velox installs per user in `%LOCALAPPDATA%\Programs\VeloxDownloader` (no administrator rights required), adds an entry to **Installed apps**, creates a Start Menu shortcut, and optionally a desktop shortcut.

> **SmartScreen:** the installer is not code-signed yet, so Windows may show *"Windows protected your PC"*. Choose **More info → Run anyway**.

### Linux (x64)

Download the installer and mark it executable:

```bash
curl -LO https://github.com/z3mog/VeloxDownloader/releases/latest/download/velox-downloader-setup-linux-x64
chmod +x velox-downloader-setup-linux-x64
./velox-downloader-setup-linux-x64
```

The app installs to `~/.local/share/velox-downloader`, creates `~/.local/share/applications/velox-downloader.desktop` and an optional desktop shortcut.

Runtime dependencies by distro family:

- **Debian / Ubuntu / Mint / Pop!_OS:**

  ```bash
  sudo apt install libwebkit2gtk-4.1-0 libgtk-3-0 libayatana-appindicator3-1
  ```

  On Ubuntu 24.04+ / Debian 13+ (t64 transition), use `libgtk-3-0t64` instead of `libgtk-3-0`.

- **Arch / Manjaro / EndeavourOS:**

  ```bash
  sudo pacman -S webkit2gtk-4.1 gtk3 libayatana-appindicator
  ```

- **Fedora / Nobara:**

  ```bash
  sudo dnf install webkit2gtk4.1 gtk3 libayatana-appindicator-gtk3
  ```

  On RHEL/CentOS/Rocky/Alma, enable EPEL first if the appindicator package is not found.

- **openSUSE (Tumbleweed / Leap):**

  ```bash
  sudo zypper install libwebkit2gtk-4_1-0 gtk3 libayatana-appindicator3-1
  ```

The installer displays the Debian/Ubuntu command if any required library is missing.

### Upgrading from v0.1.0 (old NSIS installer)

v0.1.0 used the old NSIS installer and `tauri-plugin-updater`, which cannot understand the new `tar.zst` packages. Download and run the new Setup **once**; it detects the previous NSIS installation, migrates it (keeping your configuration and downloads in `%APPDATA%\velox-downloader`), and from then on updates are handled by the app itself.

### Install the Browser Extension

After installing the desktop app:

1. **Run the app once** — the app registers the native messaging host on every startup for Chrome, Chromium, Edge, Brave, and Firefox.
2. **Chrome / Chromium / Edge / Brave:** load `dist_chrome/` as an unpacked extension or install the packaged extension.
3. **Firefox:** install from [Firefox Add-ons](https://addons.mozilla.org/es-ES/firefox/addon/velox-downloader/) or load `dist_firefox/` as a temporary add-on.

> **Important: disable the browser download-location dialog.** Browser capture only works reliably when the browser saves downloads directly to its default folder. If the native “Save As” / “ask where to save” dialog is enabled, captured downloads can fail to be captured or get stuck reopening the dialog.
>
> - **Chrome / Chromium:** open `chrome://settings/downloads` and turn off **Ask where to save each file before downloading**.
> - **Microsoft Edge:** open `edge://settings/downloads` and turn off **Ask where to save each file before downloading** (also turn off **Ask me what to do with each download** if it is shown).
> - **Brave:** open `brave://settings/downloads` and turn off **Ask where to save each file before downloading**.
> - **Firefox:** open `about:preferences#general` -> **Downloads** and select **Save files to** instead of **Always ask you where to save files**.

> **Linux limitation:** browsers installed as Snap or Flatpak run in a sandbox and may not be able to launch the native messaging host. Use distribution packages (`.deb`/`.rpm`/native) for full browser integration.

---

## Updates

Updates use signed release metadata instead of the GitHub API:

1. The app checks `releases/latest/download/manifest.json` at startup and every 6 hours (and from the tray menu **Check for updates**; **Buscar actualizaciones** in the Spanish UI).
2. The manifest signature (minisign) is verified **before** parsing; package URLs and SHA256 hashes come only from the signed manifest.
3. The matching `.tar.zst` package is downloaded in the background to the user cache and its SHA256 is verified.
4. The UI shows **"Update ready — restart to apply"**. The user can apply it from **Settings → Updates**, from the tray, or automatically on quit if **"Apply updates on close"** is enabled.
5. Applying an update launches `<install>/installer --update --wait-pid <pid> --launch`; the installer re-verifies the signature and hash, waits for the app to exit, swaps files atomically with rollback, and relaunches the app.

---

## Development

### Prerequisites

- **Node.js** 22.15+ (release scripts use built-in `zlib` zstd support)
- **Rust** stable toolchain
- Linux: `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `patchelf`

### Desktop App (`app/`)

```bash
cd app
npm install
npm run dev            # Vite dev server on port 1420
npm run build          # TypeScript check + Vite production build
npx tauri build --no-bundle
```

### Installer (`installer/`)

The installer is a separate Tauri 2 project (no shared crate with the app) so its binary stays small and fast.

```bash
cd installer
npm install
npm run dev            # Vite dev server on port 1421
npx tauri build --no-bundle
```

Outputs: `app/src-tauri/target/release/velox-downloader(.exe)` and `installer/src-tauri/target/release/velox-installer(.exe)`.

### Browser Extensions (`extension/`)

```bash
cd extension
npm install
npm run build          # Chrome -> dist_chrome/
npm run build:firefox  # Firefox -> dist_firefox/
```

### Release Build (local)

```powershell
powershell -ExecutionPolicy Bypass -File build-release.ps1
```

### Publishing a Release (CI)

Before tagging, bump every manifest in one command: `node scripts/set-version.mjs 0.3.2`.

Push a tag matching the version (for example `v0.3.1`, or `v0.3.1-rc.1` for a pre-release). `.github/workflows/release.yml`:

1. Verifies the tag matches `app`, `installer` and `extension` versions (`scripts/check-version.mjs`).
2. Builds the installer first, then the app, on Windows and Ubuntu 22.04 (`tauri build --no-bundle`).
3. Packages `velox-downloader-<version>-<platform>.tar.zst` and the standalone setup binaries (`scripts/package.mjs`).
4. Builds extension zips, generates `manifest.json` (`scripts/make-manifest.mjs`), and signs it with `tauri signer sign`.
5. Publishes all assets with `gh release create`.

Required repository secrets:

- `TAURI_SIGNING_PRIVATE_KEY` — private key generated with `tauri signer generate`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` — its password

The matching public key must be embedded in `PUBKEY` in both `installer/src-tauri/src/consts.rs` and `app/src-tauri/src/updater.rs`.

### CLI Contract (installer binary)

| Arguments | Behavior |
|-----------|----------|
| *(none)* | Install if not installed; otherwise show up-to-date or offer update |
| `--update` | Update mode. Options: `--wait-pid <pid>`, `--package <path>` (only accepted inside the updates cache), `--launch`, `--silent` |
| `--uninstall` | Uninstall mode. Options: `--keep-data`, `--delete-data`, `--silent` |
| `--silent` | No window; exit code 0 means success |

Useful environment variables:

- `VELOX_MANIFEST_URL` (debug builds only) — override manifest URL, e.g. for a pre-release.
- `VELOX_INSTALLER_NO_ROUNDED=1` — disable rounded corners on Linux without a compositor.

### Release Artifacts

Each `vX.Y.Z` release publishes:

- `velox-downloader-X.Y.Z-windows-x64.tar.zst` / `velox-downloader-X.Y.Z-linux-x64.tar.zst`
- `manifest.json` and `manifest.json.sig`
- `velox-downloader-setup-windows-x64.exe` / `velox-downloader-setup-linux-x64` (stable, unversioned names for fixed download links)
- `chrome-extension.zip` / `firefox-extension.zip`

---

## Configuration & Data Locations

User data always lives outside the installation folder, so updates never touch it:

| Data | Windows | Linux |
|------|---------|-------|
| Config & checkpoints | `%APPDATA%\velox-downloader\` | `~/.config/velox-downloader/` |
| Installer logs | `%LOCALAPPDATA%\velox-downloader\logs\installer.log` | `~/.local/state/velox-downloader/installer.log` |
| Update cache | `%LOCALAPPDATA%\velox-downloader\updates\<version>\` | `~/.cache/velox-downloader/updates/<version>/` |
| Install folder | `%LOCALAPPDATA%\Programs\VeloxDownloader\` | `~/.local/share/velox-downloader/` |

---

## Native Messaging

The app registers the native messaging host on **every startup** (idempotent, so reinstalling in a new path fixes itself):

- **Windows:** `%APPDATA%\velox-downloader\com.velox.downloader-host.json` plus registry keys under `HKCU\Software\{Google\Chrome, Mozilla, Microsoft\Edge}\NativeMessagingHosts\com.velox.downloader`.
- **Linux:** `com.velox.downloader.json` (file name matches the manifest `name` field, as Linux requires) in the native messaging folders for Chrome, Chromium, Edge, Brave, and Firefox.

**Do not ship** `extension/native-messaging-host.json` — it contains a hardcoded development path.

---

## Project Structure

```
Velox V2/
├── .github/workflows/release.yml   # CI: build matrix, manifest signing, release
├── scripts/
│   ├── check-version.mjs           # Tag vs. app/installer versions
│   ├── package.mjs                 # Builds tar.zst package + setup binary
│   └── make-manifest.mjs           # Builds signed manifest source
├── build-release.ps1               # Local release build
├── icon.png                        # Source icon
├── app/                            # Tauri 2 desktop app
│   ├── src-tauri/src/
│   │   ├── main.rs                 # Tauri setup, download pipeline, tray, native messaging bridge
│   │   ├── updater.rs              # Own updater: signed manifest, background download, apply on restart
│   │   ├── native_host.rs          # Native messaging registration (Windows + Linux)
│   │   └── download/               # Download engine, probe, resolver, checkpoints, rate limiter
│   └── src/                        # React 18 + TypeScript + Tailwind frontend
├── installer/                      # Standalone Tauri 2 installer (no embedded app)
│   ├── src/                        # React + TypeScript installer UI (6 states, ES/EN)
│   └── src-tauri/src/
│       ├── main.rs                 # CLI modes, Tauri commands, singleton, relocation
│       ├── flows.rs                # Install / update / uninstall flows
│       ├── manifest.rs, verify.rs  # Signed manifest (verified before parsing), SHA256
│       ├── download.rs, extract.rs # Streaming download + hashing, safe tar.zst extraction
│       ├── swap.rs                 # Atomic swap with rollback and orphan recovery
│       ├── process.rs              # Find/kill processes inside install folder
│       ├── native_host.rs          # Native messaging registration
│       └── integration/            # Windows registry/.lnk, Linux .desktop/icons
└── extension/                   # Chrome & Firefox MV3 extension
    ├── src/pages/background/       # Service worker
    ├── src/pages/popup/            # Popup UI
    ├── src/pages/options/          # Options page
    └── src/pages/content/          # Content script
```

---

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/your-feature`)
3. Commit your changes (`git commit -m "feat: add your feature"`)
4. Push to the branch (`git push origin feature/your-feature`)
5. Open a Pull Request

---

## License

Velox Downloader is licensed under the [GNU Affero General Public License v3.0](https://www.gnu.org/licenses/agpl-3.0.html).

Copyright (c) 2026 Zemog.

You may use, modify, and distribute the software, provided that:

- Derivative works are distributed under the same license.
- The complete corresponding source code is made available to anyone who receives the software, including users interacting with it over a network.
- Copyright and license notices are preserved.

Commercial use is allowed, but the AGPL does not permit turning the code into a proprietary product. See the `LICENSE` file for the full terms.

---

## Acknowledgments

Built with [Tauri](https://tauri.app/), [React](https://reactjs.org/), and the open-source community.
