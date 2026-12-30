@echo off
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%APPDATA%\npm;%PATH%"
start "" conhost.exe --headless node hub.mjs start
echo G2 Hub is starting. You can close this window.
timeout /t 4 >nul
