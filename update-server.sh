#!/bin/bash
# Puts this program on a server of yours and starts it there: bash update-server.sh [its ssh name, "alt" if you say nothing]
# A second machine that only hears (named like the server, with -voice behind it, in your ssh settings) gets its part first.
# Build the app first (node pack-app.mjs). Checks, pictures and private settings stay here. Nothing happens while a talk is on.
set -euo pipefail; cd "$(dirname "$0")"; to="${1:-alt}"; list="$(mktemp)"; trap 'rm -f "$list"' EXIT
if ssh -n "$to" 'ls ~/.g2-hub/live/*.json' >/dev/null 2>&1; then echo "A talk is on there. Try again when it is over."; exit 1; fi
git ls-files -co --exclude-standard | grep -vE '^(docs/|check-|gallery|film|.*\.test\.mjs|.*\.png|.*\.cmd|.*\.ps1)' > "$list"
if grep -iE 'token|config\.json$|devices\.json$|\.env|\.pem$' "$list"; then echo "Stopped: that is private."; exit 1; fi
if ssh -G "$to-voice" | grep -qi '^proxyjump'; then tar -czf - hear.mjs hear-child.mjs | ssh "$to-voice" 'tar xzf - -C ~/hub'; echo "The machine that hears has its new part."; fi
tar -czf - -T "$list" app/dist | ssh "$to" 'rm -rf ~/hub.new && mkdir ~/hub.new && tar xzf - -C ~/hub.new && rm -rf ~/hub.old && { [ ! -d ~/hub ] || mv ~/hub ~/hub.old; } && mv ~/hub.new ~/hub && sudo systemctl restart g2-hub'
sleep 15; ssh -n "$to" 'if systemctl is-active --quiet g2-hub && tail -5 ~/.g2-hub/hub.log | grep -q "relay is ready"; then rm -rf ~/hub.old; echo "The server runs the new program."; else echo "It did not start. The one before is in ~/hub.old."; exit 1; fi'
