# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Velox V2 is a desktop download manager with browser integration. Data flow:

```
Browser Extension (MV3) → Native Messaging → Tauri App (Rust backend, TCP on port 36777/36778/36779)
```

Components: `app/` (Tauri 2 desktop app) + `extension-v2/` (Chrome MV3 extension).

## Build & Run Commands

### Desktop App (`app/`)
```bash
cd app
npm run dev        # Vite dev server on port 1420 (frontend only)
npm run tauri      # Tauri CLI (builds Rust backend + frontend)
npm run build      # TypeScript check + Vite production build
```

### Extension V2 (`extension-v2/`)
```bash
cd extension-v2
npm run dev            # Watch build for Chrome (via nodemon)
npm run dev:firefox    # Watch build for Firefox
npm run build          # Production build for Chrome
npm run build:firefox  # Production build for Firefox
```
Output goes to `dist_chrome/` or `dist_firefox/`. Load the `dist_chrome/` folder as an unpacked extension.

### Dev Setup
```bash
dev-setup.bat   # Builds Rust backend, registers native messaging host
```

### Dev Batch Commands
```bash
cargo run -- --register-native-host    # Register native messaging
cargo run -- --check-native-host       # Check native host registration
cargo run -- --unregister-native-host  # Remove native host registration
```

## Architecture

### Desktop App (`app/`)

**Frontend** (React 18 + TypeScript + Tailwind CSS 3 + Radix UI + i18next):
- `src/main.tsx` → entry point, renders `<App />`
- `src/App.tsx` → root component, wraps `<DownloadManager />` in `<ToastProvider />`
- `src/components/download-manager.tsx` → central state manager; fetches config & downloads via Tauri `invoke()`, listens to `new-download` and `download-progress` events, manages CDN link recovery
- `src/components/file-table.tsx` → main download list table
- `src/components/toolbar.tsx` → top bar with speed controls, concurrency, queue management
- `src/components/filter-sidebar.tsx` → left sidebar filtering by status/file type
- `src/components/download-dialog.tsx` → URL input dialog (validates URL via `check_url` command)
- `src/components/download-options.tsx` → path/filename selection before starting download
- `src/components/download-detail.tsx` → detail panel for a single download
- `src/components/context-menu.tsx` → right-click context menu on downloads
- `src/components/delete-dialog.tsx` → confirmation dialog for deleting downloads
- `src/components/link-expired-modal.tsx` → modal for CDN link recovery
- `src/components/speedometer.tsx` → speed visualization widget
- `src/components/toast.tsx` → toast notification system
- `src/components/ui/` → Radix-based primitives (button, checkbox, dialog, input, select, table)
- `src/i18n/` → internationalization with `react-i18next`, locales: `en/`, `es/`
- `src/types/download-progress.ts` → frontend progress type
- `src/lib/file-types.ts` → file type categorization
- `src/lib/formatters.ts` → formatting utilities, file type inference
- `src/lib/utils.ts` → general utility functions

**Backend** (Rust, Tauri 2, `app/src-tauri/src/`):
- `main.rs` → Tauri app setup, all `#[tauri::command]` handlers, TCP server (native messaging relay on ports 36777/36778/36779), config management, centralized download pipeline (`pipeline_add_download`), path variable expansion (`%date%`, `%domain%`, `%content_type%`, etc.), proxy broadcast, legacy compatibility layer
- `download/mod.rs` → module wiring, re-exports all submodules
- `download/types.rs` → shared `DownloadProgress` struct
- `download/engine.rs` → `DownloadEngine` (`Engine` struct) — async download manager with chunked downloads, speed limiting, concurrent queue, progress events, checkpoint save/restore, work-stealing monitor, retry logic
- `download/task.rs` → `DownloadTask` struct (id, url, filename, chunks, status, speed tracking), `ChunkInfo`, `DiskWritePacket`
- `download/chunk.rs` → `download_chunk_with_progress()` — HTTP Range request for single chunk with rate limiting and pause support
- `download/strategy.rs` → `HostStrategy` — per-host download behavior (timeouts, chunk counts, compression, CDN tuning, work-stealing config)
- `download/probe.rs` → `ProbeResult` — deep URL probe: validates content, detects anti-bot pages, checks Range support, extracts filename/etag/metadata
- `download/headers.rs` → Intelligent HTTP header builder — centralizes all header construction per host strategy, User-Agent spoofing (Chrome 136)
- `download/resolver.rs` → URL resolver for file-hosting services: gofile.io, dropbox, Google Drive, pixeldrain, mediafire, 1fichier
- `download/io_writer.rs` → Single-threaded disk I/O actor via mpsc channel + BufWriter (16MB buffer), reports I/O errors via watch channel
- `download/checkpoint.rs` → `CheckpointManager` — persists download state to disk for resume across app restarts
- `download/rate_limiter.rs` → token bucket rate limiter
- `download/retry.rs` → retry logic for failed chunks

**Tauri Config** (`app/src-tauri/`):
- `tauri.conf.json` → Tauri 2 config: window without decorations, 1200x800, starts maximized
- `capabilities/default.json` → permissions: core, window controls, dialog, opener, clipboard-manager
- Plugins: `tauri-plugin-dialog`, `tauri-plugin-clipboard-manager`, `tauri-plugin-opener`, `tauri-plugin-shell`
- Uses `pnpm`, `pnpm-workspace.yaml` at app root

**Key IPC**: Frontend communicates with Rust via Tauri's `invoke()` (commands listed in `generate_handler![]` in main.rs). Rust emits events (`new-download`, `download-progress`, `download-status`) that the frontend listens to via `listen()`.

### Extension V2 (`extension-v2/`)

Chrome MV3 extension built with vite-web-extension template, React 19 + TypeScript + Tailwind CSS 4.

- `src/pages/background/index.ts` → service worker: persistent native messaging connection with auto-reconnect, intercepts `browser.downloads.onCreated`, applies capture rules (enabled/global-pause/domain-block/domain-pause), forwards to native app via persistent port, captures cookies for auth wall bypass, context menu capture, config/stats management in `browser.storage.local`, domain blocked list sync with desktop app, bypass URL cache for rejected downloads
- `src/pages/popup/Popup.tsx` → popup UI: enable/disable toggle, global pause, blocked/allowed domain lists, stats (today/total)
- `src/pages/options/Options.tsx` → options page for detailed configuration
- `src/pages/newtab/Newtab.tsx` → new tab page
- `src/pages/panel/Panel.tsx` → devtools panel
- `src/pages/devtools/` → devtools integration
- `src/pages/content/index.tsx` → content script (React-based)
- `src/locales/en/messages.json` → i18n messages
- `src/types/messenger.ts` → messenger type definitions

Message types between popup/options ↔ background: `get_config`, `set_config`, `get_stats`, `toggle_enabled`, `toggle_global_pause`, `export_config`, `import_config`, `reset_stats`

Native messaging: persistent `browser.runtime.connectNative('com.velox.downloader')` with auto-reconnect, requestId-based response routing, 30s timeout.

**Permissions**: `activeTab`, `downloads`, `nativeMessaging`, `storage`, `contextMenus`, `tabs`, `cookies`

### Legacy Components (removed)
- Extension V1 (`extension/`) — removed, replaced by V2
- Native Messaging Bridge (`msgtunnel/`) — removed, native messaging handled directly in Rust

## Key Design Decisions

- **Single source of truth**: The Rust download engine is authoritative for download state. The frontend syncs via Tauri events, never maintains its own download state independently.
- **Checkpoint-based resume**: Download progress is persisted to disk via `CheckpointManager`, allowing resume after app restart.
- **Chunked downloads**: Files are split into configurable chunks (8 default) downloaded in parallel via HTTP Range requests. Dynamic speed limit distribution across active downloads. Work-stealing monitor rebalances slow chunks.
- **Per-host strategies**: Download behavior (timeouts, compression, chunk counts, user-agent) adapts per host via `HostStrategy` configuration.
- **Hosted-file resolver**: Landing pages (gofile.io, dropbox, Google Drive, etc.) are auto-resolved to direct download links.
- **Deep URL probe**: Before downloading, URLs are probed for content type, Range support, anti-bot detection, cookies, and metadata extraction.
- **Persistent native messaging**: Extension maintains persistent port with auto-reconnect, including cookie capture for auth wall bypass.
- **CDN link recovery**: Modal for handling expired CDN links with referrer and cookie re-capture.
- **Internationalization**: i18n with `react-i18next`, English and Spanish locales.
- **Tray icon**: Rust backend configured with tray-icon feature.
- **Path variable expansion**: Save paths support variables: `%date%`, `%year%`, `%month%`, `%day%`, `%content_type%`, `%domain%`.
