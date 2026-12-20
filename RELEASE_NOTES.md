## What's new in v0.3.2

A small maintenance patch focused on reliability, current dependencies and faster builds.

> **Important for browser capture:** turn off your browser's download-location dialog before using the extension. If **Ask where to save each file before downloading** (Chrome, Chromium, Edge, Brave) or **Always ask you where to save files** (Firefox) is enabled, captured downloads can fail or get stuck reopening the Save As dialog.
>
> - Chrome / Chromium: `chrome://settings/downloads`
> - Microsoft Edge: `edge://settings/downloads` (also disable **Ask me what to do with each download** if present)
> - Brave: `brave://settings/downloads`
> - Firefox: `about:preferences#general` -> **Downloads** -> select **Save files to**

### Fixes
- **Firefox downloads:** captured downloads now wait for Firefox to report their real size instead of being accepted with an unknown size, improving reliability for large files.
- Fixed the **With error** filter so it matches all failed statuses.
- Stabilized the file-watcher refresh behavior and removed build, TypeScript, ESLint and Rust clippy warnings.

### Faster builds
- The desktop app and installer now build in parallel locally and in GitHub Actions, with the Linux build using the faster `lld` linker too.
- Development builds use line-tables-only debug info, making incremental rebuilds faster and debug output smaller.
- Release builds keep the same size and performance settings.

### Updated dependencies
- **Frontend:** React 19.3, Vite 8.4, Tailwind CSS 4.3 through the Vite plugin, TypeScript 7.1 for the app and installer, TypeScript 6 with ESLint 9 flat config for the extension, plus current Tauri JS/CLI, i18next, Radix and lucide icons.
- **Rust:** reqwest 0.13, tokio 1.55, windows 0.101, rand 0.10, sha2 0.11, base64 0.23, minisign-verify 0.3, dirs 7, zstd 0.14, sysinfo 0.40 and Tauri 2.13.1 for the installer.
- These updates bring faster installs and builds, less configuration, current browser/API support and fewer deprecation warnings while preserving the release binary profile.
