#!/usr/bin/env bash
# Temporary: waits for the test phone's token on GitHub, sends it one request as the server does, and calls it off after 40 s.
set -euo pipefail
cd ~/companion-project
U=https://github.com/kapoordeepti1985-cmd/companion-project/releases/download/app-test/push-token.txt
for i in $(seq 200); do T=$(curl -fsSL "$U" 2>/dev/null || true); [ -n "$T" ] && break; sleep 10; done
[ -n "$T" ] || { echo "No token came"; exit 1; }
echo "Token received $(date -u +%T)"
sleep 420   # the phone first does its other checks (drive.mjs)
printf %s "$T" | sudo docker compose --env-file .env -f deploy/docker-compose.yml -f deploy/server/docker-compose.server.yml exec -T auth python -c '
import sys, time
from common import push
t = sys.stdin.read()
push._send_android(t, {"title": "New request: Errands and shopping", "body": "₹199 · 04 Jan, 04:30 PM · Sector 50", "tag": "real1", "ring": True}, 600)
print("Request sent", time.strftime("%H:%M:%S", time.gmtime()), flush=True)
time.sleep(40)
push._send_android(t, {"over": True, "tag": "real1"}, 600)
print("Called off", time.strftime("%H:%M:%S", time.gmtime()))'
