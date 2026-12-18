#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Builds Velox V2 for release: Tauri app (installers) + Chrome/Firefox extensions.
    Packages everything into a release folder ready for GitHub.
    Run from repo root: .\build-release.ps1
#>

param(
    [switch]$SkipTauri,
    [switch]$SkipExtensions
)

$ErrorActionPreference = "Stop"

function Write-Step($msg) {
    Write-Host "`n========== $msg ==========" -ForegroundColor Cyan
}

function Write-OK($msg) {
    Write-Host "  [OK] $msg" -ForegroundColor Green
}

$repoRoot = "D:\Proyectos\Velox V2"
$releaseDir = "$repoRoot\release"

# Clean release dir
if (Test-Path $releaseDir) { Remove-Item -Recurse -Force $releaseDir }
New-Item -ItemType Directory -Path $releaseDir -Force | Out-Null
New-Item -ItemType Directory -Path "$releaseDir\extensions" -Force | Out-Null
New-Item -ItemType Directory -Path "$releaseDir\extensions\chrome" -Force | Out-Null
New-Item -ItemType Directory -Path "$releaseDir\extensions\firefox" -Force | Out-Null
New-Item -ItemType Directory -Path "$releaseDir\installers" -Force | Out-Null

# ---- 1. Chrome Extension ----
if (-not $SkipExtensions) {
    Write-Step "Building Chrome Extension"
    Set-Location "$repoRoot\extension-v2"
    npm run build
    Copy-Item -Recurse -Force "$repoRoot\extension-v2\dist_chrome\*" "$releaseDir\extensions\chrome\"
    Write-OK "Chrome extension packaged"
}

# ---- 2. Firefox Extension ----
if (-not $SkipExtensions) {
    Write-Step "Building Firefox Extension"
    Set-Location "$repoRoot\extension-v2"
    npm run build:firefox
    Copy-Item -Recurse -Force "$repoRoot\extension-v2\dist_firefox\*" "$releaseDir\extensions\firefox\"
    Write-OK "Firefox extension packaged"
}

# ---- 3. Tauri App (installers) ----
if (-not $SkipTauri) {
    Write-Step "Building Tauri App (Frontend + Rust + Installers)"
    Set-Location "$repoRoot\app"
    npm run tauri build

    $nsisFile = Get-ChildItem "$repoRoot\app\src-tauri\target\release\bundle\nsis\*.exe" | Select-Object -First 1
    $msiFile  = Get-ChildItem "$repoRoot\app\src-tauri\target\release\bundle\msi\*.msi"  | Select-Object -First 1

    if ($nsisFile) {
        Copy-Item -Force $nsisFile.FullName "$releaseDir\installers\"
        Write-OK "NSIS installer: $($nsisFile.Name)"
    } else {
        Write-Host "  [!] NSIS installer not found" -ForegroundColor Yellow
    }

    if ($msiFile) {
        Copy-Item -Force $msiFile.FullName "$releaseDir\installers\"
        Write-OK "MSI installer: $($msiFile.Name)"
    } else {
        Write-Host "  [!] MSI installer not found" -ForegroundColor Yellow
    }
}

# ---- 4. Native messaging host config (for reference) ----
Write-Step "Adding native messaging reference"
$nmHostPath = "$repoRoot\extension-v2\native-messaging-host.json"
if (Test-Path $nmHostPath) {
    Copy-Item -Force $nmHostPath "$releaseDir\"
    Write-OK "native-messaging-host.json copied (dev reference)"
}

# ---- 5. Release summary ----
Write-Step "Release Build Complete"
Write-Host "`nRelease folder: $releaseDir" -ForegroundColor Yellow
Write-Host "`nInstallers:" -ForegroundColor White
Get-ChildItem "$releaseDir\installers\" | ForEach-Object { Write-Host "  $($_.Name)  ---  $($_.Length / 1MB).ToString('0.00') MB" -ForegroundColor White }
Write-Host "`nExtensions:" -ForegroundColor White
Write-Host "  Chrome: $releaseDir\extensions\chrome\" -ForegroundColor White
Write-Host "  Firefox: $releaseDir\extensions\firefox\" -ForegroundColor White

Write-Host "`nGitHub Release steps:" -ForegroundColor Yellow
Write-Host "  1. Test installer on clean Windows" -ForegroundColor White
Write-Host "  2. Run installed app once (auto-registers native messaging host)" -ForegroundColor White
Write-Host "  3. Load extensions\chrome\ in Chrome (unpacked)" -ForegroundColor White
Write-Host "  4. Zip extensions\firefox\ for Firefox Add-ons" -ForegroundColor White
Write-Host "  5. Upload installers + zips to GitHub Releases" -ForegroundColor White