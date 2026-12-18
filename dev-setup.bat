@echo off
REM ═══════════════════════════════════════════════════
REM  Velox V2 — Dev Setup Script
REM  Registers the native messaging host for development
REM ═══════════════════════════════════════════════════

echo.
echo  ╔══════════════════════════════════════════╗
echo  ║   Velox V2 — Dev Environment Setup      ║
echo  ╚══════════════════════════════════════════╝
echo.

set "PROJECT_DIR=%~dp0"
set "APP_DIR=%PROJECT_DIR%app\src-tauri"

echo [1/3] Building Rust backend (debug)...
cd /d "%APP_DIR%"
cargo build 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo ERROR: Rust build failed. Check cargo output above.
    pause
    exit /b 1
)
echo        Rust build OK.

echo.
echo [2/3] Registering native messaging host...
cargo run -- --register-native-host 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo ERROR: Registration failed.
    pause
    exit /b 1
)

echo.
echo [3/3] Checking registration...
cargo run -- --check-native-host 2>&1

echo.
echo  ╔══════════════════════════════════════════════════╗
echo  ║   Setup Complete!                               ║
echo  ╠══════════════════════════════════════════════════╣
echo  ║  Extension IDs configured:                      ║
echo  ║  V1: denchmdangcaaghjoffnpincbhbfgjmk           ║
echo  ║  V2: cmnejfhdbdfgkggiihcgigdbdabcelaf           ║
echo  ╠══════════════════════════════════════════════════╣
echo  ║  To load the extension in Chrome:               ║
echo  ║  1. Go to chrome://extensions                   ║
echo  ║  2. Enable "Developer mode"                     ║
echo  ║  3. Load unpacked: extension-v2\dist_chrome      ║
echo  ╠══════════════════════════════════════════════════╣
echo  ║  Commands:                                      ║
echo  ║  cargo run -- --register-native-host  (re-reg)  ║
echo  ║  cargo run -- --check-native-host    (status)   ║
echo  ║  cargo run -- --unregister-native-host (remove) ║
echo  ╚══════════════════════════════════════════════════╝
echo.

pause
