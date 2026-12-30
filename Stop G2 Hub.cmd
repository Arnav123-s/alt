@echo off
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%APPDATA%\npm;%PATH%"
node hub.mjs stop
timeout /t 4 >nul
