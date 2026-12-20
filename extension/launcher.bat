@echo off
REM VeloxDownloader Native Messaging Launcher
REM This script launches the VeloxDownloader app for native messaging communication

REM Launch the app from release folder
cd /d "C:\Users\cellg\Documents\Velox V2\app\src-tauri\target\release"

REM Launch the app (stdin/stdout used for native messaging)
start /b "" "velox-downloader.exe"