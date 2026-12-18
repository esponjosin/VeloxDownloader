# GitHub Release Workflow & Auto-Update Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prepare Velox V2 for GitHub release with CI/CD builds, auto-update support, proper taskbar/tray icons, and an improved tray context menu.

**Architecture:**
- Tauri 2 desktop app (Rust backend + React frontend)
- GitHub Actions builds Windows installers (NSIS + MSI) on tags/releases
- tauri-plugin-updater checks GitHub Releases for new versions
- Updater public key embedded in app; release artifacts signed by GitHub Actions
- Improved tray menu: Show/Hide, Open Downloads, Settings, Check for Updates, Quit

**Tech Stack:** Rust (Tauri 2), tauri-plugin-updater, GitHub Actions, NSIS/MSI installers

**Spec:** CLAUDE.md (project overview), PRODUCT.md (product requirements), DESIGN.md (design system)

## Global Constraints

- Tauri version: 2.x
- Windows target: x64 MSVC
- Updater endpoints point to GitHub Releases API
- Icon files live in `app/src-tauri/icons/`
- Release artifacts stored in `release/` folder

## Review Focus

1. Updater public key mismatch — app won't accept updates if key doesn't match release signature
2. Tray menu item IDs must be unique and match the match arms
3. NSIS/MSI installers must include the built frontend (dist/) so app works offline
4. Native messaging host path must resolve to installed .exe, not dev path

---

### Task 1: Add tauri-plugin-updater dependency

**Files:**
- Modify: `app/src-tauri/Cargo.toml`

**Interfaces:**
- Consumes: none
- Produces: `tauri-plugin-updater = "2"` added to `[dependencies]`

- [ ] **Step 1: Add updater dependency to Cargo.toml**

Add `tauri-plugin-updater = "2"` to the `[dependencies]` section.

- [ ] **Step 2: Verify cargo compiles**

Run: `cargo check` in `app/src-tauri/`
Expected: compiles without errors

---

### Task 2: Configure updater in tauri.conf.json

**Files:**
- Modify: `app/src-tauri/tauri.conf.json`

**Interfaces:**
- Consumes: none
- Produces: updated config with `updater` section pointing to GitHub Releases

- [ ] **Step 1: Add updater config**

Add to tauri.conf.json:
```json
"updater": {
  "active": true,
  "endpoints": [
    "https://api.github.com/repos/esponjosin/velox-downloader/releases/latest"
  ],
  "dialog": false,
  "pubkey": "<TO_BE_GENERATED>"
}
```

- [ ] **Step 2: Verify config parses**

Run: `cargo check` to ensure config is valid

---

### Task 3: Initialize updater plugin and add update commands in main.rs

**Files:**
- Modify: `app/src-tauri/src/main.rs`

**Interfaces:**
- Consumes: `tauri_plugin_updater::init()` from Cargo.toml dependency
- Produces: updater registered, `check_for_updates` command enhanced to use plugin

- [ ] **Step 1: Import updater plugin**

Add `use tauri_plugin_updater::UpdaterExt;` (or similar import based on plugin API)

- [ ] **Step 2: Register updater plugin**

Add `.plugin(tauri_plugin_updater::init())` to the Tauri builder chain

- [ ] **Step 3: Add update commands**

Add `check_for_updates` and `download_and_install_update` commands using `app.handle().updater()`

- [ ] **Step 4: Add commands to invoke_handler**

Register the new commands in `generate_handler![]`

---

### Task 4: Improve tray context menu

**Files:**
- Modify: `app/src-tauri/src/main.rs`

**Interfaces:**
- Consumes: none
- Produces: richer tray menu with Show/Hide, Downloads, Settings, Check for Updates, Quit

- [ ] **Step 1: Add tray menu items**

Replace current 2-item menu (Show/Hide, Quit) with:
- Show / Hide (toggle)
- Separator
- Abrir Velox (open main window)
- Configuración (open settings)
- Buscar actualizaciones (trigger check_for_updates)
- Separator
- Salir (quit)

- [ ] **Step 2: Wire menu events to commands**

Connect each menu item to appropriate Tauri command or window action

---

### Task 5: Create GitHub Actions release workflow

**Files:**
- Create: `.github/workflows/release.yml`

**Interfaces:**
- Consumes: git tags (v*), pushes to main
- Produces: Windows installers (NSIS, MSI), extension builds, GitHub Release

- [ ] **Step 1: Create release workflow**

Workflow triggers on:
- push to tags matching `v*`
- manual dispatch (workflow_dispatch)

Jobs:
1. `build-windows`: runs on windows-latest, builds Tauri app (NSIS + MSI), builds Chrome + Firefox extensions
2. `create-release`: creates GitHub Release, uploads all artifacts

- [ ] **Step 2: Configure build steps**

- Install Rust, Node.js, pnpm
- Build frontend + Rust release
- Run `tauri build`
- Copy artifacts to release folder

---

### Task 6: Create GitHub Actions update/signing workflow

**Files:**
- Create: `.github/workflows/update.yml` (or integrate into release.yml)

**Interfaces:**
- Consumes: none
- Produces: signed update artifacts, updater metadata

- [ ] **Step 1: Configure signing**

Use `tauri-signer` action to sign update artifacts with private key stored as GitHub secret

---

### Task 7: Verify icon configuration for taskbar and tray

**Files:**
- Modify: `app/src-tauri/tauri.conf.json`
- Possibly: `app/src-tauri/icons/icon.ico`

**Interfaces:**
- Consumes: existing icon files
- Produces: verified icon references in bundle config

- [ ] **Step 1: Verify icon paths in tauri.conf.json**

Ensure `bundle.icon` points to correct .ico and .icns files

- [ ] **Step 2: Verify tray icon**

Tray uses `app-icon.png` from tauri.conf.json or default; ensure it points to a valid icon

---

### Task 8: Test release build end-to-end

**Files:**
- none

**Interfaces:**
- Consumes: all previous tasks
- Produces: working installers in `release/` folder

- [ ] **Step 1: Run full release build**

Run `powershell -ExecutionPolicy Bypass -File build-release.ps1`

- [ ] **Step 2: Verify installers exist**

Check `release/installers/` has .exe and .msi

- [ ] **Step 3: Verify extensions exist**

Check `release/extensions/chrome/` and `release/extensions/firefox/`