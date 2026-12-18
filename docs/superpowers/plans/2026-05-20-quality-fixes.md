# Velox V2 Quality Fixes — Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox `- [ ]` syntax.

**Goal:** Range fallback for non-Range servers, extension downloads show UI dialog, filename collision avoidance, delete popup centering, download list persistence, full i18n (en+es).

**Tech Stack:** Rust/Tauri, React 18, TypeScript, react-i18next, chrome extension APIs

---

## Phase 0: Doc Discovery Summary

### Allowed APIs
- `std::path::Path::new(p).exists()` — file check
- `std::fs::remove_file(p)` — file delete
- `reqwest::Client::get()` without Range — full-file fallback
- `AppHandle::emit(event, payload)` — frontend events
- `react-i18next`: `useTranslation()`, `t('key')`, `I18nextProvider`
- `i18next`: JSON translation files

### Anti-Patterns
- Don't use `std::sync::Mutex` across .await — use `tokio::sync::Mutex`
- Don't call `invoke('remove', ...)` — command doesn't exist
- Don't set `failed=true` for Range-not-supported — blocks recovery
- CSS `transform` in animation overrides centering `translate(-50%,-50%)` — must compose
- Don't cleanup checkpoint for completed downloads — need persistence

---

## Phase 1: Range Fallback + Link Expiry Detection

### Task 1.1: Add `range_not_supported` flag to ChunkInfo

**Files:** `app/src-tauri/src/download/task.rs`

- [ ] Add field to ChunkInfo struct (after `failed`): `pub range_not_supported: Arc<AtomicBool>,`
- [ ] Add `#[serde(skip, default)]` attribute
- [ ] Update `ChunkInfo::new()` — set to `Arc::new(AtomicBool::new(false))`
- [ ] Update `ChunkInfo::from_serde()` — copy from serialized
- [ ] Update `ChunkInfoSerde` — add `#[serde(default)] pub range_not_supported: bool,`
- [ ] Update `to_serde()` — include `range_not_supported` field
- [ ] Commit

### Task 1.2: Set `range_not_supported` instead of `failed` in chunk.rs

**Files:** `app/src-tauri/src/download/chunk.rs`

- [ ] In 200 handler: change `failed.store(true)` to `range_not_supported.store(true)`, add comment
- [ ] Commit

### Task 1.3: Add fallback single-chunk download in engine.rs

**Files:** `app/src-tauri/src/download/engine.rs`

- [ ] Add `use futures_util::StreamExt;` and `use reqwest::header::{ACCEPT, USER_AGENT};` to imports
- [ ] Add `use tokio::io::AsyncWriteExt;` to imports
- [ ] Add `fallback_full_download()` function — plain GET, BufWriter, speed limiting, pause support, link expiry detection (403/404/410/451), returns `Result<u64, String>`
- [ ] After completion poll loop where `any_failed` computed: check if ALL failures are `range_not_supported`, if so call `fallback_full_download`, on success clear `any_failed` flag
- [ ] For expired link: set `task.status = DownloadStatus::Failed("Link expired or inaccessible (HTTP {code})")` — referrer preserved in `task.referrer`
- [ ] Commit

### Phase 1 Verification
- [ ] `cargo build` — zero errors
- [ ] `cargo test` — all pass
- [ ] Test with non-Range server — single-chunk fallback completes
- [ ] Test with expired link — task marked Failed with referrer preserved

---

## Phase 2: Extension Downloads Show UI Dialog + Filename Collision

### Task 2.1: Add `pending-download` event and `confirm_download` command

**Files:** `app/src-tauri/src/main.rs`

- [ ] Add `confirm_download` Tauri command (url, filename, path, size, referrer) → calls `pipeline_add_download`
- [ ] Register in `generate_handler![]`
- [ ] Modify native messaging `"new_download"` handler: replace `pipeline_add_download` call with URL resolution + `emit("pending-download", {...})` to frontend
- [ ] Same for TCP handler
- [ ] Commit

### Task 2.2: Frontend listens for `pending-download`

**Files:** `app/src/components/download-manager.tsx`

- [ ] Add `pendingDownload` state: `{ url, filename, size, referrer } | null`
- [ ] Add `listen('pending-download', ...)` — sets downloadUrl/Filename/Size, opens DownloadOptions
- [ ] Update `handleOptionsSubmit` — when `pendingDownload` set, calls `confirm_download` instead of `add_download`
- [ ] Commit

### Task 2.3: Filename collision avoidance

**Files:** `app/src-tauri/src/download/engine.rs` — `add_download_with_id` method

- [ ] After computing `save_path`, add loop: while file exists on disk, append `_1`, `_2`, etc.
- [ ] Update `filename` variable to match new name
- [ ] Safety limit: max 9999
- [ ] Commit

### Phase 2 Verification
- [ ] Extension sends download → DownloadOptions dialog appears
- [ ] User picks path → download starts with chosen settings
- [ ] Same file downloaded twice → second is `file_1.ext`

---

## Phase 3: UI Fixes + Download Persistence

### Task 3.1: Fix delete dialog centering

**Files:** `app/src/components/delete-dialog.tsx`

- [ ] Remove `animate-scale-in` class from `DialogContent` — Radix handles fade-in without breaking centering
- [ ] Commit

### Task 3.2: Persist completed downloads + filter missing files

**Files:** `engine.rs`, `main.rs`, `download-manager.tsx`

- [ ] In `engine.rs` completion path: stop deleting checkpoint for completed downloads
- [ ] Add `Engine::remove_task_and_file(id, delete_file)` method — removes from tasks HashMap, deletes file+part if requested, cleans checkpoint
- [ ] Add `remove_download` Tauri command in main.rs — calls `engine.remove_task_and_file`, register in handler
- [ ] Add `check_files_exist` Tauri command — takes `Vec<String>` paths, returns `Vec<bool>`
- [ ] Frontend: after initial load, for completed files, batch-check file existence, filter out missing ones
- [ ] Frontend: fix delete calls to use `invoke('remove_download', { id, deleteFile })` instead of nonexistent `invoke('remove', ...)`
- [ ] Commit

### Phase 3 Verification
- [ ] Delete dialog centered on screen
- [ ] App restart → completed downloads persist in list
- [ ] Delete file from disk → entry removed from list on next load
- [ ] Delete from list only → file stays, task removed
- [ ] Delete with file → file deleted, both .part and checkpoint cleaned

---

## Phase 4: Internationalization (i18n)

### Task 4.1: react-i18next setup in Tauri app

**Files:** `app/package.json`, new `app/src/i18n/`, `app/src/main.tsx`, all 9 components

- [ ] `npm install i18next react-i18next`
- [ ] Create `app/src/i18n/index.ts` — i18next init with en/es resources, localStorage persistence
- [ ] Create `app/src/i18n/locales/en/translation.json` — extract all ~130 English strings
- [ ] Create `app/src/i18n/locales/es/translation.json` — Spanish translations
- [ ] Import `./i18n` in `main.tsx`
- [ ] Update each component: add `useTranslation()`, replace hardcoded strings with `t('key.path')`
- [ ] Add language toggle in toolbar/settings
- [ ] Commit

### Task 4.2: i18n in extension-v2

**Files:** `extension-v2/package.json`, new `extension-v2/src/i18n/`, popup/options/background

- [ ] `npm install i18next react-i18next`
- [ ] Create `extension-v2/src/i18n/index.ts` — same pattern as app, use `browser.storage.local` for lang pref
- [ ] Create translation JSONs for extension strings (~60 keys)
- [ ] Update Popup.tsx, Options.tsx — useTranslation()
- [ ] Activate Chrome manifest i18n: set `localize = true` in vite.config.base.ts, update messages.json
- [ ] Commit

### Phase 4 Verification
- [ ] App starts in English (default), shows all English text
- [ ] Switch to Spanish → all text changes, preference saved
- [ ] Extension shows translated popup
- [ ] All builds pass: cargo, tsc, extension

---

## Phase 5: Final Verification

- [ ] `cargo build --manifest-path app/src-tauri/Cargo.toml` — zero errors
- [ ] `cargo test --manifest-path app/src-tauri/Cargo.toml` — all pass
- [ ] `cd app && npx tsc --noEmit` — zero errors
- [ ] `cd extension-v2 && npm run build` — zero errors
- [ ] Full manual smoke test: range fallback, extension dialog, filename collision, delete centering, persistence, language switch
