@echo off
rem Even's own Terminal app, as a backup for T3 Code on the glasses. It shows a square code: scan it in the Even app.
rem Only on your private Tailscale line. Keep this window open while you use it. Close it to stop.
set "PATH=%ProgramFiles%\nodejs;%APPDATA%\npm;%PATH%"
title Even Terminal
call even-terminal start --tailscale
pause
