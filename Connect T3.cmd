@echo off
title Connect T3
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%APPDATA%\npm;%PATH%"
node connect-t3.mjs
pause
