## What's new in v0.3.1

### Downloads that are easier to trust
- **Batch downloads:** add several links at once, review and edit their file names and sizes, remove or add more items, and start them all together.
- **Smarter browser capture:** downloads captured from Chrome or Firefox now transfer more reliably. If the app closes or the connection drops before you confirm, the download returns to your browser instead of being lost or duplicated. The original browser download is only cancelled after the app accepts it, so you do not end up with corrupted partial files.
- **Better file names:** links that hide the real name behind redirects (for example GitHub release assets) now keep the file name suggested by the server.
- **Safer completion checks:** a download is only marked as finished when the file is complete and its size matches what was expected. If finalizing fails, you get a clear error instead of a broken `.part` file marked as done.

### Your language, everywhere
- The system tray menu now follows the language selected in the app (English or Spanish) and remembers it after restarting.
- Changing the language in Settings now shows a proper confirmation dialog: apply it immediately (active downloads are paused safely and the app refreshes) or keep the new language for the next start.
- Added English and Spanish text for the new batch download screens.

### A cleaner, smoother interface
- Refreshed the app, browser extension and installer with a consistent dark and cyan look.
- Added smooth animations across dialogs, menus, notifications, tables and panels, with support for reduced motion.
- Improved keyboard focus, labels, screen-reader support, loading and empty states, sorting and copy controls.
- Bundled the Outfit and JetBrains Mono fonts inside the app and installer so everything looks the same offline.
- The installer now uses the Velox icon, has a polished new layout, custom checkboxes and a nicer progress display.

### Browser extension
- The popup and options pages match the app's design with crisp icons, better switches and clearer focus states.
- Improved download detection and recovery when the desktop app closes or the browser connection is interrupted.
- Firefox builds now include the proper data collection declaration and use a Firefox-specific native messaging manifest.

### Fixes and reliability
- Fixed the Windows installer error where an update could fail because the installation folder was in use by another process.
- Hidden the brief console windows that appeared when the app registered native messaging settings at startup.
- Native messaging registration now writes separate manifests for Chrome/Edge and Firefox so each browser accepts it.
- Version numbers are shared across the app, installer, extension and release tools, making future releases more consistent.
