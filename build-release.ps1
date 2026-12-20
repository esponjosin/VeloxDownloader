#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Builds Velox V2 for release: installer, Tauri app, tar.zst package and browser extensions.
    Run from repo root: .\build-release.ps1
#>

param(
    [switch]$SkipTauri,
    [switch]$SkipExtensions
)

$ErrorActionPreference = "Stop"
$repoRoot = $PSScriptRoot
$releaseDir = Join-Path $repoRoot "release"
$distDir = Join-Path $repoRoot "dist"

function Write-Step($msg) {
    Write-Host "`n========== $msg ==========" -ForegroundColor Cyan
}

function Write-OK($msg) {
    Write-Host "  [OK] $msg" -ForegroundColor Green
}

if (Test-Path $releaseDir) { Remove-Item -Recurse -Force $releaseDir }
New-Item -ItemType Directory -Path $releaseDir -Force | Out-Null

$tauriConf = Get-Content (Join-Path $repoRoot "app\src-tauri\tauri.conf.json") -Raw | ConvertFrom-Json
$version = $tauriConf.version
$tag = "v$version"

# ---- 1. Chrome Extension ----
if (-not $SkipExtensions) {
    Write-Step "Building Chrome Extension"
    Set-Location (Join-Path $repoRoot "extension")
    npm run build
    Compress-Archive -Path (Join-Path $repoRoot "extension\dist_chrome\*") -DestinationPath (Join-Path $releaseDir "chrome-extension.zip") -Force
    Write-OK "Chrome extension packaged"
}

# ---- 2. Firefox Extension ----
if (-not $SkipExtensions) {
    Write-Step "Building Firefox Extension"
    Set-Location (Join-Path $repoRoot "extension")
    npm run build:firefox
    Compress-Archive -Path (Join-Path $repoRoot "extension\dist_firefox\*") -DestinationPath (Join-Path $releaseDir "firefox-extension.zip") -Force
    Write-OK "Firefox extension packaged"
}

if (-not $SkipTauri) {
    Write-Step "Building Installer and Desktop App in parallel"
    $buildJobs = @(
        Start-Job -ScriptBlock {
            param($dir)
            Set-Location $dir
            if (-not (Test-Path "node_modules")) {
                npm install
                if ($LASTEXITCODE -ne 0) { throw "npm install failed in $dir" }
            }
            npx tauri build --no-bundle
            if ($LASTEXITCODE -ne 0) { throw "tauri build failed in $dir" }
        } -ArgumentList (Join-Path $repoRoot "installer")
        Start-Job -ScriptBlock {
            param($dir)
            Set-Location $dir
            if (-not (Test-Path "node_modules")) {
                npm install
                if ($LASTEXITCODE -ne 0) { throw "npm install failed in $dir" }
            }
            npx tauri build --no-bundle
            if ($LASTEXITCODE -ne 0) { throw "tauri build failed in $dir" }
        } -ArgumentList (Join-Path $repoRoot "app")
    )
    Wait-Job $buildJobs | Out-Null
    $failed = $false
    foreach ($job in $buildJobs) {
        Receive-Job $job -ErrorAction Continue
        if ($job.State -eq "Failed") { $failed = $true }
    }
    $buildJobs | Remove-Job -Force
    if ($failed) { throw "Rust/Tauri build failed" }

    Write-Step "Packaging release artifacts"
    Set-Location $repoRoot
    if (Test-Path $distDir) { Remove-Item -Recurse -Force $distDir }
    $asset = "windows-x64"
    if ($IsLinux) { $asset = "linux-x64" }
    node scripts/package.mjs $asset $tag
    Copy-Item -Force (Join-Path $distDir "*") $releaseDir
    Write-OK "Package and setup binary copied to release/"
}

Write-Step "Release Build Complete"
Write-Host "`nRelease folder: $releaseDir" -ForegroundColor Yellow
Get-ChildItem $releaseDir | ForEach-Object {
    Write-Host ("  {0}  ({1:N2} MB)" -f $_.Name, ($_.Length / 1MB)) -ForegroundColor White
}
Write-Host "`nPublish with a git tag (v$version). GitHub Actions builds both platforms, generates and signs manifest.json, and creates the release." -ForegroundColor Yellow
