#!/usr/bin/env bash
# Nightly database backup (deployment step D4). Run by cron as the deploy user:
#   30 2 * * * deploy /opt/brightpath/deploy/scripts/backup.sh >> /var/log/brightpath-backup.log 2>&1
#
# 1. pg_dump (custom format) from the postgres container, encrypted with age (public key only on the server)
# 2. uploaded off the server with rclone: daily/, plus weekly/ on Sundays and monthly/ on the 1st
# 3. old copies pruned (daily 8 days, weekly 35 days, monthly 186 days); a few kept locally
# 4. status written as Prometheus metrics for Grafana (alert: no successful backup for 26 hours)
#
# Settings: deploy/.env (database name and user) and deploy/.env.backup (see backup.env.example).
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$DEPLOY_DIR"

BACKUP_ENV_FILE="${BACKUP_ENV_FILE:-$DEPLOY_DIR/.env.backup}"
[[ -f .env ]] || { echo "deploy/.env is missing" >&2; exit 1; }
[[ -f "$BACKUP_ENV_FILE" ]] || { echo "$BACKUP_ENV_FILE is missing (copy backup.env.example)" >&2; exit 1; }

envval() { grep -E "^$1=" "$2" | tail -1 | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//'; }

POSTGRES_USER="$(envval POSTGRES_USER .env)"
POSTGRES_DB="$(envval POSTGRES_DB .env)"
BACKUP_REMOTE="$(envval BACKUP_REMOTE "$BACKUP_ENV_FILE")"
BACKUP_AGE_RECIPIENT="$(envval BACKUP_AGE_RECIPIENT "$BACKUP_ENV_FILE")"
BACKUP_LOCAL_DIR="$(envval BACKUP_LOCAL_DIR "$BACKUP_ENV_FILE")"
BACKUP_LOCAL_KEEP="$(envval BACKUP_LOCAL_KEEP "$BACKUP_ENV_FILE")"
BACKUP_METRICS_DIR="$(envval BACKUP_METRICS_DIR "$BACKUP_ENV_FILE")"
BACKUP_LOCAL_DIR="${BACKUP_LOCAL_DIR:-/var/backups/brightpath}"
BACKUP_LOCAL_KEEP="${BACKUP_LOCAL_KEEP:-3}"
BACKUP_METRICS_DIR="${BACKUP_METRICS_DIR:-/var/lib/brightpath-metrics}"

for v in POSTGRES_USER POSTGRES_DB BACKUP_REMOTE BACKUP_AGE_RECIPIENT; do
  [[ -n "${!v}" ]] || { echo "$v is not set" >&2; exit 1; }
done

METRICS_FILE="$BACKUP_METRICS_DIR/backup.prom"
stamp="$(date +%Y-%m-%dT%H%M%S)"
file="$BACKUP_LOCAL_DIR/brightpath-$stamp.dump.age"
started="$(date +%s)"

# Always take settings from deploy/.env: a variable exported in the shell would otherwise override it
# during compose interpolation (e.g. a POSTGRES_PASSWORD left over from a dev .env) and silently
# give the containers a different password from the one the database was created with.
compose() {
  env -u POSTGRES_USER -u POSTGRES_PASSWORD -u POSTGRES_DB -u REDIS_PASSWORD -u API_HOST -u SITE_HOST -u COMPOSE_PROFILES \
    -u GRAFANA_CLOUD_API_KEY -u BACKUP_METRICS_DIR \
    docker compose -f docker-compose.prod.yml --env-file .env "$@"
}

log() { printf '%s backup: %s\n' "$(date -Is)" "$*"; }

# Keep the last success values when a run fails, so the "age of last good backup" stays true.
prev_metric() {
  if [[ -f "$METRICS_FILE" ]]; then awk -v m="$1" '$1 == m { print $2 }' "$METRICS_FILE"; fi
}

write_metrics() { # $1 = success|failure, $2 = size in bytes (success only)
  mkdir -p "$BACKUP_METRICS_DIR"
  local now last_ok last_size last_fail tmp
  now="$(date +%s)"
  last_ok="$(prev_metric brightpath_backup_last_success_timestamp_seconds)"
  last_size="$(prev_metric brightpath_backup_last_size_bytes)"
  last_fail="$(prev_metric brightpath_backup_last_failure_timestamp_seconds)"
  if [[ "$1" == "success" ]]; then last_ok="$now"; last_size="$2"; else last_fail="$now"; fi
  tmp="$(mktemp "$BACKUP_METRICS_DIR/.backup.prom.XXXXXX")"
  {
    echo "# HELP brightpath_backup_last_success_timestamp_seconds Unix time of the last successful database backup."
    echo "# TYPE brightpath_backup_last_success_timestamp_seconds gauge"
    echo "brightpath_backup_last_success_timestamp_seconds ${last_ok:-0}"
    echo "# HELP brightpath_backup_last_size_bytes Size of the last successful encrypted backup."
    echo "# TYPE brightpath_backup_last_size_bytes gauge"
    echo "brightpath_backup_last_size_bytes ${last_size:-0}"
    echo "# HELP brightpath_backup_last_failure_timestamp_seconds Unix time of the last failed backup run (0 = never)."
    echo "# TYPE brightpath_backup_last_failure_timestamp_seconds gauge"
    echo "brightpath_backup_last_failure_timestamp_seconds ${last_fail:-0}"
    echo "# HELP brightpath_backup_last_duration_seconds How long the last backup run took."
    echo "# TYPE brightpath_backup_last_duration_seconds gauge"
    echo "brightpath_backup_last_duration_seconds $(( now - started ))"
  } >"$tmp"
  chmod 644 "$tmp"
  mv "$tmp" "$METRICS_FILE"
}

on_error() {
  local code=$?
  log "FAILED (exit $code)"
  rm -f "$file"
  write_metrics failure || true
  exit "$code"
}
trap on_error ERR

mkdir -p "$BACKUP_LOCAL_DIR"
chmod 700 "$BACKUP_LOCAL_DIR"

log "dumping $POSTGRES_DB"
compose exec -T postgres \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner \
  | age -r "$BACKUP_AGE_RECIPIENT" -o "$file"

size="$(stat -c %s "$file")"
if (( size < 1024 )); then
  log "dump is suspiciously small ($size bytes)"
  false
fi
log "encrypted dump $(basename "$file") ($size bytes)"

name="$(basename "$file")"
rclone copyto "$file" "$BACKUP_REMOTE/daily/$name"
if [[ "$(date +%u)" == "7" ]]; then rclone copyto "$file" "$BACKUP_REMOTE/weekly/$name"; fi
if [[ "$(date +%d)" == "01" ]]; then rclone copyto "$file" "$BACKUP_REMOTE/monthly/$name"; fi
log "uploaded to $BACKUP_REMOTE"

prune() { # $1 = folder, $2 = max age; folders appear only after their first copy
  if rclone lsf --max-depth 1 "$BACKUP_REMOTE/$1" >/dev/null 2>&1; then
    rclone delete --min-age "$2" "$BACKUP_REMOTE/$1" || log "could not prune $1 (backup itself is fine)"
  fi
}
prune daily 8d
prune weekly 35d
prune monthly 186d
# Local copies: keep only the newest few.
find "$BACKUP_LOCAL_DIR" -maxdepth 1 -name 'brightpath-*.dump.age' -printf '%T@ %p\n' \
  | sort -rn | tail -n +"$(( BACKUP_LOCAL_KEEP + 1 ))" | cut -d' ' -f2- | xargs -r rm -f

write_metrics success "$size"
log "done in $(( $(date +%s) - started ))s"
