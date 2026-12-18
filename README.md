# Velox Downloader

**Velox Downloader** is a premium, open-source desktop download manager with browser extension integration for Chrome, Firefox, and Edge. It captures downloads from your browser and processes them with parallel chunked downloading, speed control, queues, CDN link recovery, and resume-after-restart via checkpoints.

---

## 🚀 Features

| Feature | Description |
|---------|-------------|
| **Parallel Chunked Downloads** | Files are split into configurable chunks (8 by default) downloaded in parallel via HTTP Range requests for maximum speed |
| **Browser Integration** | Chrome, Firefox, and Edge extensions capture downloads via native messaging and forward them to the desktop app |
| **Speed Limiting** | Per-download and global speed limits using a token bucket rate limiter |
| **Queues** | Organize downloads into named queues with intelligent concurrency |
| **Auto-Resume** | Checkpoint-based resume allows continuing downloads after app restart or system reboot |
| **CDN Link Recovery** | Auto-resolves file-hosting landing pages (gofile.io, Dropbox, Google Drive, Pixeldrain, MediaFire, 1fichier) to direct download links |
| **Deep URL Probe** | Validates content, detects anti-bot pages, checks Range support, extracts filename/ETag/metadata before downloading |
| **Taskbar Progress** | Windows taskbar progress bar shows aggregated progress of all active downloads |
| **Tray Menu** | System tray with Show/Hide, Open, Settings, Check for Updates, and Quit |
| **Auto-Update** | Checks GitHub Releases for new versions and can download/install updates automatically |
| **Path Variables** | Save paths support variables: `%date%`, `%year%`, `%month%`, `%day%`, `%content_type%`, `%domain%` |
| **Per-Host Strategies** | Download behavior (timeouts, compression, chunk counts, User-Agent) adapts per host |

---

## 📦 Installation

### Download Installers

Go to the [Releases](https://github.com/esponjosin/VeloxDownloader/releases) page and download:

- **NSIS Installer**: `VeloxDownloader_x.x.x_x64-setup.exe`
- **MSI Installer**: `VeloxDownloader_x.x.x_x64_en-US.msi`

### Install the Browser Extension

After installing the desktop app:

1. **Run the app once** — this auto-registers the native messaging host for Chrome, Firefox, and Edge
2. **Chrome**: Go to `chrome://extensions`, enable Developer mode, and load `dist_chrome/` as an unpacked extension (or install from Chrome Web Store)
3. **Firefox**: Load `dist_firefox/` as a temporary add-on, or install from Firefox Add-ons

---

## 🛠️ Development

### Prerequisites

- **Node.js** 20+
- **pnpm** 9+
- **Rust** stable toolchain

### Build the Desktop App (Tauri)

```bash
cd app
npm install
npm run build          # Frontend TypeScript + Vite build
npm run tauri build    # Rust release build + NSIS + MSI installers
```

Output installers:
- `src-tauri/target/release/bundle/nsis/VeloxDownloader_*_setup.exe`
- `src-tauri/target/release/bundle/msi/VeloxDownloader_*_en-US.msi`

### Build the Browser Extensions

```bash
cd extension-v2
npm install
npm run build          # Chrome extension -> dist_chrome/
npm run build:firefox  # Firefox extension -> dist_firefox/
```

### Full Release Build

From the repository root:

```powershell
powershell -ExecutionPolicy Bypass -File build-release.ps1
```

This builds the Tauri app, both extensions, and packages everything into the `release/` folder.

### Development Mode

```bash
# Terminal 1: Desktop app
cd app
npm run tauri

# Terminal 2: Chrome extension (watch mode)
cd extension-v2
npm run dev
```

---

## 🏗️ Architecture

```
Browser Extension (MV3) → Native Messaging → Tauri App (Rust backend)
```

### Desktop App (`app/`)

**Frontend** — React 18 + TypeScript + Tailwind CSS 3 + Radix UI + i18next (EN/ES)

**Backend** — Rust, Tauri 2:
- `main.rs` — Tauri setup, native messaging TCP server, download pipeline, path variable expansion, proxy broadcast, auto-update
- `download/engine.rs` — DownloadEngine with chunked downloads, speed limiting, concurrent queue, progress events, checkpoint save/restore
- `download/task.rs` — DownloadTask with chunk info and speed tracking
- `download/chunk.rs` — HTTP Range request chunk download
- `download/probe.rs` — URL validation, anti-bot detection, Range support check
- `download/resolver.rs` — File-hosting service resolver (gofile.io, Dropbox, Google Drive, etc.)
- `download/checkpoint.rs` — Persists download state for resume across restarts

### Extension V2 (`extension-v2/`)

Chrome MV3 + Firefox extension built with Vite, React 19, Tailwind CSS 4:
- `src/pages/background/` — Service worker with native messaging connection
- `src/pages/popup/` — Enable/disable, global pause, domain lists, stats
- `src/pages/options/` — Detailed configuration page
- `src/pages/content/` — Content script for page interaction

---

## ⚙️ Configuration

Configuration is stored in `%APPDATA%\velox-downloader\config.json` and managed through:
- The desktop app UI (settings panel)
- The extension popup/options (synced via native messaging)

Key settings:
- Download folder and path templates
- Default chunk count (connections)
- Speed presets (Unlimited / Low / Medium / High)
- Blocked domains
- Proxy servers
- Queues

---

## 🔄 Auto-Update

The app checks for updates via the GitHub Releases API:

```
https://api.github.com/repos/esponjosin/velox-downloader/releases/latest
```

When a new release is published, users can click **"Buscar actualizaciones"** (Check for Updates) in the tray menu to download and install the new version.

For signed updates, the updater public key is embedded in `tauri.conf.json` and releases are signed via GitHub Actions.

---

## 📁 Native Messaging

The Rust app auto-registers the native messaging host on first run:
- Writes host config to `%APPDATA%\velox-downloader\com.velox.downloader-host.json`
- Registers registry keys for Chrome, Firefox, and Edge
- Uses the installed `.exe` path automatically

**Do not ship** `extension-v2/native-messaging-host.json` — it contains a hardcoded development path. The app handles registration.

---

## 🧩 Project Structure

```
Velox V2/
├── .github/workflows/release.yml   # GitHub Actions CI/CD
├── build-release.ps1              # Full release build script
├── dev-setup.bat                  # Development setup (Rust build + native messaging registration)
├── RELEASE.md                     # Release process documentation
├── icon.png                       # Source icon
├── app/                           # Tauri desktop app
│   ├── src-tauri/                 # Rust backend
│   ├── src/                       # React frontend
│   └── package.json
├── extension-v2/                  # Chrome & Firefox extension
│   ├── src/pages/background/      # Service worker
│   ├── src/pages/popup/           # Popup UI
│   ├── src/pages/options/         # Options page
│   ├── src/pages/content/         # Content script
│   └── manifest.json
└── docs/                          # Project documentation
    ├── CLAUDE.md                  # Architecture & codebase guide
    ├── DESIGN.md                  # Design system
    └── PRODUCT.md                 # Product requirements
```

---

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/your-feature`)
3. Commit your changes (`git commit -m "feat: add your feature"`)
4. Push to the branch (`git push origin feature/your-feature`)
5. Open a Pull Request

---

## 📄 License

MIT License. See the `LICENSE` file for details.

---

## 🙏 Acknowledgments

Built with [Tauri](https://tauri.app/), [React](https://reactjs.org/), and the open-source community.