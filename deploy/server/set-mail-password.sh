#!/usr/bin/env bash
# Saves the Gmail App password that sends sign-in codes, then restarts the parts that use it. Run on the server:
#   bash deploy/server/set-mail-password.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
read -rsp "Paste the 16-letter Gmail App password (it stays hidden), then press Enter: " P; echo
P=${P//[[:space:]]/}
if ! [[ "$P" =~ ^[a-zA-Z]{16}$ ]]; then
  echo "That isn't 16 letters, so nothing was changed. Run this again."; exit 1
fi
umask 077
T=$(mktemp .env.XXXXXX)
grep -v '^SMTP_PASSWORD=' .env > "$T"
printf 'SMTP_PASSWORD=%s\n' "$P" >> "$T"
mv "$T" .env
echo "Saved. Restarting..."
sudo docker compose --env-file .env -f deploy/docker-compose.yml -f deploy/server/docker-compose.server.yml up -d >/dev/null 2>&1
echo "Done. Sign-in codes can now be sent."
