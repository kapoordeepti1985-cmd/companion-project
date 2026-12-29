#!/usr/bin/env bash
# Puts new code from GitHub online by itself. A timer runs this every 5 minutes (see enable-auto-update.sh).
#   new commit on the branch -> did GitHub's tests pass? -> back up the database -> replace the running copies
#   one by one, so the website stays open -> check the website -> undo if it fails
# GitHub (.github/workflows/test-and-release.yml) uploads ready-made images for a commit only after every test
# passed. No images = not tested yet, or the tests failed: then nothing happens here.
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

if [ -z "${IMAGES:-}" ]; then   # ghcr.io/<owner>/<repository>, from the address the code came from
  IMAGES=$(git remote get-url origin | sed -E 's#^(https://([^/@]*@)?github\.com/|git@github\.com:)##; s#(\.git)?/?$##')
  IMAGES=ghcr.io/${IMAGES,,}
fi
HOST=$(grep '^COMPANION_HOST=' .env | cut -d= -f2)
d() { sudo docker "$@"; }
dc() { d compose --env-file .env -f deploy/docker-compose.yml -f deploy/server/docker-compose.server.yml "$@"; }

for i in services web; do
  if ! why=$(d pull -q "$IMAGES/$i:$NEW" 2>&1); then
    echo "Waiting: ${NEW:0:7} has no tested images on GitHub yet (${why##*$'\n'})"; exit 0
  fi
done

running() { dc ps -q "$1"; }

# start a new copy next to the old one, wait until it is healthy, then stop the old one
replace() {
  local s=$1 old want have
  old=$(running "$s")
  if [ -n "$old" ]; then
    want=$(d image inspect -f '{{.Id}}' "saathi-$2:live") || return 1
    want="$want $(dc config --hash "$s" | awk '{print $2}')" || return 1
    have=$(d inspect -f '{{.Image}} {{index .Config.Labels "com.docker.compose.config-hash"}}' $old) || return 1
    [ "$have" = "$want" ] && return 0
  fi
  if [ -z "$old" ] || [ "$s" = chat ]; then   # live chats are held in memory: never two copies of chat
    dc up -d --no-build --no-deps --wait --wait-timeout 300 "$s"; return
  fi
  dc up -d --no-build --no-deps --no-recreate --scale "$s=$(($(wc -w <<<"$old") + 1))" --wait --wait-timeout 300 "$s" || return 1
  sleep 12   # nginx looks for new copies every 3 seconds, and lets a request finish
  d stop -t 10 $old >/dev/null && d rm $old >/dev/null
}

release() {  # $1 = commit; its images are already named saathi-*:live
  git checkout -q --detach "$1" || return 1
  local s path n
  for s in auth profile match booking payment ai admin chat; do replace "$s" services || return 1; done
  replace web web || return 1
  dc up -d --no-build --wait --wait-timeout 300 || return 1   # anything else that changed (database or Caddy settings)
  # git replaces the file, so Caddy sees a new Caddyfile only after a restart (a second or two)
  if [ "$(sha256sum < deploy/server/Caddyfile)" != "$(dc exec -T caddy cat /etc/caddy/Caddyfile | sha256sum)" ]; then
    dc restart caddy || return 1
  fi
  for path in / /cities; do
    for n in $(seq 1 12); do
      curl -fsSk -o /dev/null --max-time 10 -H 'X-Requested-With: fetch' --resolve "$HOST:443:127.0.0.1" "https://$HOST$path" && continue 2
      sleep 5
    done
    echo "The website did not answer on $path"; return 1
  done
}

# While copies are replaced, a service that is away for a moment is no reason for an alert email (services/common/alerts.py)
updating() {
  if [ "$1" = on ]; then dc exec -T payment sh -c 'mkdir -p /data/alerts && touch /data/alerts/updating' || true
  else dc exec -T payment rm -f /data/alerts/updating || true; fi
}

leftovers() {  # copies that a failed update started but never finished
  local s old
  for s in auth profile match booking payment ai admin web; do
    for old in $(running "$s"); do
      [ "$(d inspect -f '{{.State.Health.Status}}' "$old" 2>/dev/null || true)" != unhealthy ] || d rm -f "$old" >/dev/null
    done
  done
}

echo "Updating ${OLD:0:7} -> ${NEW:0:7}: $(git log -1 --format=%s "$NEW")"
mkdir -p "$HOME/backups"; chmod 700 "$HOME/backups"
dump="$HOME/backups/before-${NEW:0:7}-$(date +%Y%m%d-%H%M).sql.gz"
( umask 077; dc exec -T postgres pg_dump -U app platform | gzip > "$dump" ) || { rm -f "$dump"; echo "Backup failed, so nothing was updated"; exit 1; }
ls -1t "$HOME"/backups/before-*.sql.gz | tail -n +8 | xargs -r rm --

for i in services web; do
  d tag "saathi-$i:live" "saathi-$i:previous"
  d tag "$IMAGES/$i:$NEW" "saathi-$i:live"
  d rmi "$IMAGES/$i:$NEW" >/dev/null   # only the extra name; the image stays as saathi-*:live
done
updating on; trap 'updating off' EXIT
if release "$NEW"; then
  rm -f "$STATE/failed"
  d image prune -f >/dev/null || true
  echo "Live: ${NEW:0:7}"
else
  echo "$NEW" > "$STATE/failed"
  echo "Update ${NEW:0:7} failed. Going back to ${OLD:0:7}"
  for i in services web; do d tag "saathi-$i:previous" "saathi-$i:live"; done
  leftovers
  release "$OLD" && echo "Back on ${OLD:0:7}"
  exit 1
fi
