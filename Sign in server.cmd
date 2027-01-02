@echo off
title Sign your server in to OpenCode
rem Your server (called "alt" in this computer's ssh settings) gets your OpenCode account: the free AIs count for you there, and paid DeepSeek can step in.
rem You approve it yourself in the browser. No key is typed, shown or kept on this computer.
echo.
echo   1. "OpenCode account" is already picked below: press Enter.
echo   2. A link and a code appear. Ctrl + click the link (or copy it into Chrome).
echo   3. Check that the code is the same, and approve. Then wait here for "Done".
echo.
ssh -t alt "opencode auth login opencode --standalone && opencode auth list --standalone | grep -qi opencode && sed -i 's/\"plan\": false/\"plan\": true/' ~/.g2-hub/config.json && grep -q '\"plan\": true' ~/.g2-hub/config.json && sudo systemctl restart g2-hub && echo && echo Done. Your server is signed in, and paid DeepSeek can step in. || echo Not signed in. Nothing else changed."
echo.
pause
