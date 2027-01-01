#!/usr/bin/env bash
# Starts the eight services (private, on 127.0.0.1:8001-8008) and nginx on Railway's $PORT.
# If either stops, the container stops and Railway restarts it.
set -euo pipefail
PORT="${PORT:-8080}"
mkdir -p /data/media /data/alerts /tmp/nginx
chown -R app:app /data/media /data/alerts /tmp/nginx          # a fresh Railway volume belongs to root
sed "s/__PORT__/${PORT}/" /app/deploy/railway/nginx.conf.template > /tmp/nginx/nginx.conf
cd /app/services
setpriv --reuid=app --regid=app --init-groups python run_all.py &
setpriv --reuid=app --regid=app --init-groups nginx -c /tmp/nginx/nginx.conf -g 'daemon off;' &
wait -n
echo "a process stopped; exiting so Railway restarts the container"
exit 1
