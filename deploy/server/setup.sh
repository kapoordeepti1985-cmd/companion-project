#!/usr/bin/env bash
# Puts Saathi online on a fresh Ubuntu server (Oracle Cloud, Hostinger, any VPS). Run from the project folder:
#   bash deploy/server/setup.sh
# Safe to run again: it keeps your .env and data, and just rebuilds and restarts with the latest code.
set -euo pipefail
cd "$(dirname "$0")/../.."

say() { printf '\n\033[1;32m== %s\033[0m\n' "$*"; }

if ! command -v docker >/dev/null 2>&1; then
  say "Installing Docker"
  curl -fsSL https://get.docker.com | sudo sh
fi

# Small servers (Oracle's free 1 GB type): add 4 GB of swap so building and running fit, and build one image at a time.
if [ "$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)" -lt 3000 ]; then
  export COMPOSE_PARALLEL_LIMIT=1
  if [ -z "$(swapon --show --noheadings)" ]; then
    say "Adding 4 GB of swap (this server has little memory)"
    sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile >/dev/null && sudo swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
  fi
fi

say "Opening ports 80 and 443 on this server's firewall"
# Oracle's Ubuntu images reject everything except SSH; this is harmless elsewhere.
for p in 80 443; do
  sudo iptables -C INPUT -p tcp --dport "$p" -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 1 -p tcp --dport "$p" -j ACCEPT
done
sudo iptables -C INPUT -p udp --dport 443 -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 1 -p udp --dport 443 -j ACCEPT
if command -v netfilter-persistent >/dev/null 2>&1; then sudo netfilter-persistent save >/dev/null 2>&1 || true; fi

if command -v systemctl >/dev/null 2>&1; then
  say "Ubuntu's own security updates: at night"
  bash deploy/server/night-upgrades.sh
fi

if [ ! -f .env ]; then
  say "First run: a few questions (answers go into .env on this server only)"
  read -rp "Website address, without https (e.g. my-saathi.duckdns.org): " HOST
  read -rp "Admin email (opens the Admin page): " ADMIN
  read -rp "Gmail address that sends sign-in codes: " GMAIL
  read -rsp "Gmail App password (16 letters, hidden while you type): " GPASS; echo
  rnd() { openssl rand -hex 32; }
  umask 077
  cat > .env <<ENV
APP_ENV=production
COMPANION_HOST=${HOST}
PUBLIC_URL_COMPANION=https://${HOST}
CORS_ORIGINS=https://${HOST}
COOKIE_SECURE=1
POSTGRES_PASSWORD=$(rnd)
JWT_SECRET=$(rnd)
INTERNAL_TOKEN=$(rnd)
DATA_ENCRYPTION_KEY=$(rnd)
ADMIN_EMAILS=${ADMIN}
MAIL_MODE=smtp
DEV_EXPOSE_OTP=false
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_STARTTLS=true
SMTP_USER=${GMAIL}
SMTP_PASSWORD=${GPASS// /}
SMTP_FROM=${GMAIL}
PAYMENT_PROVIDER=razorpay
COMMISSION_PERCENT=10
APP_TZ=Asia/Kolkata
SIGNUPS_ARE_TEST=false
SEED_SAMPLE_COMPANIONS=false
AI_PROVIDER=off
WORKERS=1
ENV
  echo "Saved .env (keep a copy somewhere safe: DATA_ENCRYPTION_KEY can never change)."
fi

say "Building and starting (first time takes 5-10 minutes)"
sudo --preserve-env=COMPOSE_PARALLEL_LIMIT docker compose --env-file .env -f deploy/docker-compose.yml -f deploy/server/docker-compose.server.yml up -d --build

say "Status"
sudo docker compose --env-file .env -f deploy/docker-compose.yml -f deploy/server/docker-compose.server.yml ps
HOST=$(grep '^COMPANION_HOST=' .env | cut -d= -f2)
echo
echo "Open https://${HOST} in a minute (Caddy is getting the HTTPS certificate)."
echo "Logs:  sudo docker compose --env-file .env -f deploy/docker-compose.yml -f deploy/server/docker-compose.server.yml logs -f caddy auth"
