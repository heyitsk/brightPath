#!/usr/bin/env bash
# Deploy or update the backend on the server. Safe to run again at any time.
#   cd /opt/brightpath && deploy/scripts/deploy.sh
# Steps: pull main, build the images (API and website), start everything (migrations run first), wait until both answer.
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$DEPLOY_DIR"

if [[ ! -f .env ]]; then
  echo "deploy/.env is missing. Copy deploy/env.prod.example to deploy/.env and fill it in." >&2
  exit 1
fi

API_HOST="$(grep -E '^API_HOST=' .env | cut -d= -f2- | tr -d '"' | tr -d "'")"
SITE_HOST="$(grep -E '^SITE_HOST=' .env | cut -d= -f2- | tr -d '"' | tr -d "'")"
if [[ -z "$API_HOST" || -z "$SITE_HOST" ]]; then
  echo "API_HOST and SITE_HOST must both be set in deploy/.env" >&2
  exit 1
fi

# Always take settings from deploy/.env: a variable exported in the shell would otherwise override it
# during compose interpolation (e.g. a POSTGRES_PASSWORD left over from a dev .env) and silently
# give the containers a different password from the one the database was created with.
compose() {
  env -u POSTGRES_USER -u POSTGRES_PASSWORD -u POSTGRES_DB -u REDIS_PASSWORD -u API_HOST -u SITE_HOST -u COMPOSE_PROFILES \
    -u GRAFANA_CLOUD_API_KEY -u BACKUP_METRICS_DIR \
    docker compose -f docker-compose.prod.yml --env-file .env "$@"
}

if [[ "${SKIP_PULL:-0}" != "1" ]]; then
  echo "==> Pulling latest code"
  git -C "$DEPLOY_DIR/.." pull --ff-only
fi

echo "==> Building image"
compose build

echo "==> Starting services (migrations run first)"
compose up -d --remove-orphans

echo "==> Waiting for https://$API_HOST/health and https://$SITE_HOST/"
for _ in $(seq 1 45); do
  if curl -fsS --max-time 5 ${CURL_INSECURE:+-k} "https://$API_HOST/health" >/dev/null 2>&1 \
    && curl -fsS --max-time 10 -o /dev/null ${CURL_INSECURE:+-k} "https://$SITE_HOST/" 2>/dev/null; then
    echo "==> Healthy (API and website)"
    compose ps
    exit 0
  fi
  sleep 2
done

echo "!! The API did not become healthy within 90 seconds." >&2
compose ps >&2
compose logs --tail=50 migrate api web >&2
exit 1
