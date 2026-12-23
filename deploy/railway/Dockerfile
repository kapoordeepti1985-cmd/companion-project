# Backend for Railway: all seven services in one container, behind a small nginx that routes each path to
# its service (the same map as deploy/api_locations.conf). The website itself is on Netlify, which passes
# API calls on to this container; the live-chat socket comes here directly.
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends nginx && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --create-home app
WORKDIR /app
COPY services/requirements.txt services/requirements.txt
RUN pip install --no-cache-dir -r services/requirements.txt
COPY services/ services/
COPY db/ db/
COPY deploy/api_locations.conf deploy/security_headers.conf deploy/railway/ deploy/railway/
ENV PYTHONUNBUFFERED=1 HOST=127.0.0.1 MEDIA_DIR=/data/media WORKERS=1 DB_POOL_MAX=5
# Railway gives the port in $PORT. Photos live on a Railway volume mounted at /data.
CMD ["bash", "/app/deploy/railway/start.sh"]
