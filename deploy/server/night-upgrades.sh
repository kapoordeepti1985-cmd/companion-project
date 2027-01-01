#!/usr/bin/env bash
# Ubuntu installs its security updates by itself every day at about 6:00-7:00 UTC, which is noon in India. On a 1 GB
# server that slowed everything for a minute, and a service counted as down (30 December 2026). They stay on, but run
# at night and let the website go first. setup.sh runs this; on a server that is already set up, run it once:
#   bash deploy/server/night-upgrades.sh          undo: sudo rm /etc/systemd/system/apt-daily*/saathi.conf; sudo systemctl daemon-reload
set -euo pipefail
DIR=${SYSTEMD_DIR:-/etc/systemd/system}
put() { sudo mkdir -p "$DIR/$1.d"; sudo tee "$DIR/$1.d/saathi.conf" >/dev/null; }

timer() {  # $1 = timer, $2 = time in India
  put "$1" <<UNIT
[Timer]
OnCalendar=
OnCalendar=*-*-* $2 Asia/Kolkata
RandomizedDelaySec=10m
UNIT
}
timer apt-daily.timer 02:15           # fetches the list of updates
timer apt-daily-upgrade.timer 03:00   # installs the security updates

for s in apt-daily.service apt-daily-upgrade.service; do
  put "$s" <<UNIT
[Service]
Nice=19
CPUWeight=5
IOWeight=5
IOSchedulingClass=idle
UNIT
done
[ -n "${SYSTEMD_DIR:-}" ] && exit 0   # only written, for a test
sudo systemctl daemon-reload
sudo systemctl restart apt-daily.timer apt-daily-upgrade.timer
systemctl list-timers --no-pager apt-daily.timer apt-daily-upgrade.timer
