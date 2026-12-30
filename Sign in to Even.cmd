@echo off
title Sign in to Even
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%APPDATA%\npm;%PATH%"
echo Use the same account as in the Even app on your phone.
echo.
call evenhub login
echo.
pause
