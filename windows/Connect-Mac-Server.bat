@echo off
chcp 65001 >nul
powershell -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0AirShelf-Client-Tray.ps1"
