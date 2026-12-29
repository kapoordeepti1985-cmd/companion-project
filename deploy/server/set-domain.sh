#!/usr/bin/env bash
# Makes another address the website's main one (used in emails). Point its DNS to this server first. Run on the server:
#   bash deploy/server/set-domain.sh mera-saathi.com
# Addresses used before keep working. It takes effect at the next update, or now with:  RESTART=1 bash deploy/server/set-domain.sh ...
set -euo pipefail
cd "$(dirname "$0")/../.."
NEW=${1:-}
[[ "$NEW" =~ ^([a-z0-9-]+\.)+[a-z]{2,}$ ]] || { echo "Give the address without https, for example: mera-saathi.com"; exit 1; }
get() { grep "^$1=" .env | tail -1 | cut -d= -f2- || true; }
OLD=$(get COMPANION_HOST)
[ "$OLD" = "$NEW" ] && { echo "$NEW is already the main address."; exit 0; }
add() { case ",$1," in *",$2,"*) echo "$1";; ,,) echo "$2";; *) echo "$1,$2";; esac; }
cp -p .env ".env.before-$NEW"
umask 077
T=$(mktemp .env.XXXXXX)
grep -vE '^(COMPANION_HOST|PUBLIC_URL_COMPANION|CORS_ORIGINS|MAIN_DOMAINS)=' .env > "$T"
cat >> "$T" <<ENV
COMPANION_HOST=$NEW
PUBLIC_URL_COMPANION=https://$NEW
CORS_ORIGINS=$(add "$(get CORS_ORIGINS)" "https://$NEW")
MAIN_DOMAINS=$(add "$(add "$(get MAIN_DOMAINS)" "$OLD")" "$NEW")
ENV
mv "$T" .env
echo "Main address: $NEW ($OLD keeps working)."
[ -z "${RESTART:-}" ] || sudo docker compose --env-file .env -f deploy/docker-compose.yml -f deploy/server/docker-compose.server.yml up -d --wait
