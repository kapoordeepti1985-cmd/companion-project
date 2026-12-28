#!/usr/bin/env bash
# Puts new code from GitHub online by itself. A timer runs this every 5 minutes (see enable-auto-update.sh).
#   new commit on the branch -> back up the database -> build -> restart -> check the website -> undo if it fails
# See what happened:   journalctl -u saathi-update -n 100
# Update right now:    sudo systemctl start saathi-update
set -euo pipefail
cd "$(dirname "$0")/../.."
BRANCH=${UPDATE_BRANCH:-provider-pricing}
STATE=.git/saathi-update; mkdir -p "$STATE"
exec 9>"$STATE/lock"; flock -n 9 || exit 0

git fetch -q origin "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH"
NEW=$(git rev-parse "origin/$BRANCH"); OLD=$(git rev-parse HEAD)
[ "$NEW" = "$OLD" ] && exit 0
# a version that failed before is not tried again; the next commit is
[ "$(cat "$STATE/failed" 2>/dev/null || true)" = "$NEW" ] && exit 0

HOST=$(grep '^COMPANION_HOST=' .env | cut -d= -f2)
dc() { sudo COMPOSE_PARALLEL_LIMIT=1 docker compose --env-file .env -f deploy/docker-compose.yml -f deploy/server/docker-compose.server.yml "$@"; }

release() {  # build first, while the old version keeps running, then switch
  git checkout -q --detach "$1" && dc build -q && dc up -d --wait --wait-timeout 300 && dc restart caddy || return 1
  local path n
  for path in / /cities; do
    for n in $(seq 1 12); do
      curl -fsSk -o /dev/null --max-time 10 -H 'X-Requested-With: fetch' --resolve "$HOST:443:127.0.0.1" "https://$HOST$path" && continue 2
      sleep 5
    done
    echo "The website did not answer on $path"; return 1
  done
}

echo "Updating ${OLD:0:7} -> ${NEW:0:7}: $(git log -1 --format=%s "$NEW")"
mkdir -p "$HOME/backups"; chmod 700 "$HOME/backups"
dump="$HOME/backups/before-${NEW:0:7}-$(date +%Y%m%d-%H%M).sql.gz"
( umask 077; dc exec -T postgres pg_dump -U app platform | gzip > "$dump" ) || { rm -f "$dump"; echo "Backup failed, so nothing was updated"; exit 1; }
ls -1t "$HOME"/backups/before-*.sql.gz | tail -n +8 | xargs -r rm --

if release "$NEW"; then
  rm -f "$STATE/failed"
  sudo docker image prune -f >/dev/null || true
  echo "Live: ${NEW:0:7}"
else
  echo "$NEW" > "$STATE/failed"
  echo "Update ${NEW:0:7} failed. Going back to ${OLD:0:7}"
  release "$OLD" && echo "Back on ${OLD:0:7}"
  exit 1
fi
