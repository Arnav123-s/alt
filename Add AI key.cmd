@echo off
title Add AI key
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%APPDATA%\npm;%PATH%"
node add-key.mjs
echo.
pause
