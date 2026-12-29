#!/usr/bin/env bash
# Starts the built images the way the live server does (same compose files, empty database, made-up secrets),
# then opens the pages and asks every service something. Used by GitHub on every push.
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -f .env ] && { echo "There is already a .env here. This check is for GitHub's empty machine only."; exit 1; }
rnd() { openssl rand -hex 32; }
cat > .env <<ENV
APP_ENV=production
COMPANION_HOST=localhost
PUBLIC_URL_COMPANION=https://localhost
CORS_ORIGINS=https://localhost
COOKIE_SECURE=1
POSTGRES_PASSWORD=$(rnd)
JWT_SECRET=$(rnd)
INTERNAL_TOKEN=$(rnd)
DATA_ENCRYPTION_KEY=$(rnd)
ADMIN_EMAILS=admin@example.com
MAIL_MODE=smtp
DEV_EXPOSE_OTP=false
SMTP_HOST=smtp.invalid
SMTP_PORT=587
SMTP_USER=test@example.com
SMTP_PASSWORD=test
SMTP_FROM=test@example.com
PAYMENT_PROVIDER=razorpay
APP_TZ=Asia/Kolkata
SIGNUPS_ARE_TEST=false
SEED_SAMPLE_COMPANIONS=false
AI_PROVIDER=off
ENV
# Other ports than the live server's 80 and 443: on GitHub's machines something sometimes holds 443 already.
PORTS=$(mktemp --suffix=.yml)
printf 'services:\n  caddy:\n    ports: !override ["18080:80", "18443:443"]\n' > "$PORTS"
SITE=https://localhost:18443
dc() { docker compose --env-file .env -f deploy/docker-compose.yml -f deploy/server/docker-compose.server.yml -f "$PORTS" "$@"; }
trap 'code=$?; [ $code = 0 ] || dc logs --tail 60; dc down -v -t 2 >/dev/null 2>&1; rm -f .env "$PORTS"; exit $code' EXIT
dc up -d --no-build --wait --wait-timeout 240
get() { curl -fsSk --retry 10 --retry-delay 1 --retry-all-errors --max-time 10 -H 'X-Requested-With: fetch' "$SITE$1"; }
get / | grep -q '<div id="root">' || { echo "The homepage is not right"; exit 1; }
js=$(get / | grep -o '/assets/[^"]*\.js' | head -1)
[ "$(get "$js" | wc -c)" -gt 100000 ] || { echo "The website's program is missing"; exit 1; }
for p in /cities /service-catalogue /site/states /membership-plans; do   # public pages of three services
  body=$(get "$p") || { echo "$p does not answer"; exit 1; }
  echo "$p: ${body:0:80}"
done
for p in /auth/me /likes /conversations /ai/status; do   # the other four: they answer, and ask a stranger to sign in
  code=$(curl -sk -o /dev/null -w '%{http_code}' --max-time 10 -H 'X-Requested-With: fetch' "$SITE$p")
  [ "$code" = 401 ] || { echo "$p should ask a stranger to sign in (401), but answered $code"; exit 1; }
done
echo "The website starts and answers."
