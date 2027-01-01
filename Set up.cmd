@echo off
title Set up
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%APPDATA%\npm;%PATH%"
rem Node.js runs everything here. Windows can install it by itself.
where node >nul 2>nul
if errorlevel 1 (
  echo This needs Node.js, a free program from the Node.js Foundation.
  choice /m "Let Windows install it now"
  if errorlevel 2 goto end
  winget install --id OpenJS.NodeJS -e --source winget
)
set "PATH=%ProgramFiles%\nodejs;%PATH%"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not here yet. Get it from https://nodejs.org and start this again.
  goto end
)
node setup.mjs
:end
echo.
pause
