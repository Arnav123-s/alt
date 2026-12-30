@echo off
title Connect Calendar
cd /d "%~dp0"
type "calendar\g2-notes.gs" | clip
echo The text is copied. A Google page opens now.
echo It makes a calendar "G2 talks" and a Doc for each finished talk.
echo The title and names of the meeting you are in also go to your Listen AI (OpenCode Go).
echo.
echo 1. Click in the big text box, press Ctrl+A, then Ctrl+V, then Ctrl+S.
echo 2. At the top choose "setUp", then press Run.
echo 3. Google asks for permission: choose your own account and allow it.
echo    It may warn that Google has not checked this app. That is because it is your own.
echo    Then press Advanced and go on.
echo 4. It is done when the bottom says "It works".
echo.
start "" https://script.new
pause
