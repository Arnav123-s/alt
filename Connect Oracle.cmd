@echo off
title Connect Oracle
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%APPDATA%\npm;%PATH%"
node oracle.mjs connect
echo.
pause
