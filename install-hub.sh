#!/bin/sh
# Lets a Linux server keep the hub running, also after a restart. Undo: sh install-hub.sh remove
# The hub answers only on this computer (127.0.0.1); the phone reaches it through Tailscale. No port is opened here.
set -e
unit=/etc/systemd/system/g2-hub.service
here=$(cd "$(dirname "$0")" && pwd)
if [ "$1" = remove ]; then sudo systemctl disable --now g2-hub; sudo rm -f "$unit"; sudo systemctl daemon-reload; echo Removed.; exit 0; fi
sudo tee "$unit" > /dev/null <<EOF
[Unit]
Description=Keeps the G2 glasses hub running
After=network-online.target
Wants=network-online.target
[Service]
User=$(id -un)
WorkingDirectory=$here
ExecStart=$(command -v node) hub.mjs
Environment=PATH=$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin
Environment=HOME=$HOME
# "hub.mjs stop" ends well and stays off; only a crash starts it again.
Restart=on-failure
RestartSec=5
KillSignal=SIGINT
TimeoutStopSec=40
[Install]
WantedBy=multi-user.target
EOF
# A server is often on world time; then a talk in the evening gets the date of tomorrow.
[ "$(date +%Z)" != UTC ] || echo "This computer is on world time (UTC). Set yours: sudo timedatectl set-timezone Europe/Berlin (timedatectl list-timezones shows them)."
rm -f "$HOME/.g2-hub/off"
sudo systemctl daemon-reload; sudo systemctl enable --now g2-hub; sleep 5; echo "G2 Hub: $(systemctl is-active g2-hub)"
