#!/usr/bin/env bash
# Turns on automatic updates from GitHub (deploy/server/auto-update.sh every 5 minutes). Run once on the server:
#   bash deploy/server/enable-auto-update.sh [branch]        turn off: sudo systemctl disable --now saathi-update.timer
set -euo pipefail
cd "$(dirname "$0")/../.."
BRANCH=${1:-provider-pricing}
sudo tee /etc/systemd/system/saathi-update.service >/dev/null <<UNIT
[Unit]
Description=Put new Saathi code from GitHub online
After=network-online.target docker.service
Wants=network-online.target
[Service]
Type=oneshot
User=$(id -un)
Environment=UPDATE_BRANCH=$BRANCH
# run a copy, because the update replaces the script itself
ExecStart=/bin/bash -c 'cp $PWD/deploy/server/auto-update.sh $PWD/deploy/server/.auto-update.run && exec bash $PWD/deploy/server/.auto-update.run'
TimeoutStartSec=3600
UNIT
sudo tee /etc/systemd/system/saathi-update.timer >/dev/null <<UNIT
[Unit]
Description=Check GitHub for new Saathi code every 5 minutes
[Timer]
OnBootSec=5min
OnUnitInactiveSec=5min
[Install]
WantedBy=timers.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now saathi-update.timer
echo "On. The server now follows the '$BRANCH' branch on GitHub."
