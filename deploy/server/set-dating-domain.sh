#!/usr/bin/env bash
# Puts the dating website online at an address of its own. Point the address (DNS) to this server first. Run on the server:
#   bash deploy/server/set-dating-domain.sh dating.example.com
# It takes effect at the next update, or now with:  RESTART=1 bash deploy/server/set-dating-domain.sh ...
# Before this is set, nobody can join the dating website (services/auth_service/main.py, _check_dating_open).
set -euo pipefail
cd "$(dirname "$0")/../.."
NEW=${1:-}
[[ "$NEW" =~ ^([a-z0-9-]+\.)+[a-z]{2,}$ ]] || { echo "Give the address without https, for example: dating.example.com"; exit 1; }
get() { grep "^$1=" .env | tail -1 | cut -d= -f2- || true; }
[ "$(get COMPANION_HOST)" = "$NEW" ] && { echo "$NEW is the address of the main website. The dating website needs another one."; exit 1; }
add() { case ",$1," in *",$2,"*) echo "$1";; ,,) echo "$2";; *) echo "$1,$2";; esac; }
umask 077
cp -p .env ".env.before-dating"
T=$(mktemp .env.XXXXXX)
grep -vE '^(DATING_HOST|PUBLIC_URL_DATING|CORS_ORIGINS)=' .env > "$T"
cat >> "$T" <<ENV
DATING_HOST=$NEW
PUBLIC_URL_DATING=https://$NEW
CORS_ORIGINS=$(add "$(get CORS_ORIGINS)" "https://$NEW")
ENV
mv "$T" .env
echo "Dating website: https://$NEW"
[ -z "${RESTART:-}" ] || sudo docker compose --env-file .env -f deploy/docker-compose.yml -f deploy/server/docker-compose.server.yml up -d --wait
