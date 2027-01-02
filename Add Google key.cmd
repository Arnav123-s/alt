@echo off
title Add Google key
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%APPDATA%\npm;%PATH%"
node google-live.mjs key
echo.
pause
