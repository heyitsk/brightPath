#!/usr/bin/env bash
# Restore a database backup (deployment step D4).
#
#   restore.sh <backup> --key <age-identity-file>               # TEST: restore into a throwaway
#                                                                #   database and compare row counts with live
#   restore.sh <backup> --key <age-identity-file> --into-live   # REAL: replace the live database
#
# <backup> is a local .dump.age file or a remote path such as r2:brightpath-backups/daily/brightpath-....dump.age
# The age private key is never kept on the server: copy it up for the restore, then delete it.
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$DEPLOY_DIR"

usage() { sed -n '4,9p' "$0" >&2; exit 2; }

SRC="" KEY="" INTO_LIVE=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --key) KEY="${2:-}"; shift 2 ;;
    --into-live) INTO_LIVE=1; shift ;;
    -h|--help) usage ;;
    *)
      if [[ -n "$SRC" ]]; then usage; fi
      SRC="$1"; shift ;;
  esac
done
[[ -n "$SRC" && -n "$KEY" ]] || usage
[[ -f "$KEY" ]] || { echo "Key file not found: $KEY" >&2; exit 1; }
[[ -f .env ]] || { echo "deploy/.env is missing" >&2; exit 1; }

envval() { grep -E "^$1=" "$2" | tail -1 | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//'; }
POSTGRES_USER="$(envval POSTGRES_USER .env)"
POSTGRES_DB="$(envval POSTGRES_DB .env)"
API_HOST="$(envval API_HOST .env)"

# Always take settings from deploy/.env: a variable exported in the shell would otherwise override it
# during compose interpolation (e.g. a POSTGRES_PASSWORD left over from a dev .env) and silently
# give the containers a different password from the one the database was created with.
compose() {
  env -u POSTGRES_USER -u POSTGRES_PASSWORD -u POSTGRES_DB -u REDIS_PASSWORD -u API_HOST -u SITE_HOST -u COMPOSE_PROFILES \
    -u GRAFANA_CLOUD_API_KEY -u BACKUP_METRICS_DIR \
    docker compose -f docker-compose.prod.yml --env-file .env "$@"
}

work="$(mktemp -d)"
scratch=""
cleanup() {
  rm -rf "$work"
  if [[ -n "$scratch" ]]; then docker rm -f "$scratch" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

if [[ -f "$SRC" ]]; then
  enc="$SRC"
else
  echo "==> Downloading $SRC"
  enc="$work/backup.dump.age"
  rclone copyto "$SRC" "$enc"
fi

echo "==> Decrypting"
dump="$work/backup.dump"
age -d -i "$KEY" -o "$dump" "$enc"
echo "    $(stat -c %s "$dump") bytes"

# Exact row count of every table in schema public, as "table count" lines.
count_sql="SELECT string_agg(format('SELECT %L AS t, count(*) AS n FROM public.%I', table_name, table_name), ' UNION ALL ') FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"
row_counts() { # $1 = container exec prefix function name
  local q
  q="$("$1" psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "$count_sql")"
  [[ -n "$q" ]] || return 0
  "$1" psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -AtF ' ' -c "$q ORDER BY 1"
}
live_exec() { compose exec -T postgres "$@"; }
scratch_exec() { docker exec -i "$scratch" "$@"; }

if [[ "$INTO_LIVE" == "1" ]]; then
  echo
  echo "!! This REPLACES the live database '$POSTGRES_DB' with the backup."
  echo "!! Everything written after the backup was taken will be lost."
  read -r -p "Type RESTORE LIVE to continue: " answer
  [[ "$answer" == "RESTORE LIVE" ]] || { echo "Cancelled." >&2; exit 1; }

  echo "==> Stopping api and worker"
  compose stop api worker
  echo "==> Restoring into live"
  live_exec pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --single-transaction <"$dump"
  echo "==> Starting api and worker"
  compose up -d api worker
  if [[ -n "$API_HOST" ]]; then
    for _ in $(seq 1 30); do
      if curl -fsS --max-time 5 ${CURL_INSECURE:+-k} "https://$API_HOST/health" >/dev/null 2>&1; then
        echo "==> Live database restored; API healthy"; exit 0
      fi
      sleep 2
    done
    echo "!! Restored, but https://$API_HOST/health did not answer. Check: docker compose logs api" >&2
    exit 1
  fi
  echo "==> Live database restored"
  exit 0
fi

echo "==> Test restore into a throwaway database"
scratch="brightpath-restore-test-$$"
docker run -d --name "$scratch" -e POSTGRES_USER="$POSTGRES_USER" -e POSTGRES_PASSWORD=restore-test \
  -e POSTGRES_DB="$POSTGRES_DB" postgres:17-alpine >/dev/null
for _ in $(seq 1 60); do
  if docker exec "$scratch" pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1; then break; fi
  sleep 1
done
# The image's init restarts the server once; wait until a real query answers.
for _ in $(seq 1 30); do
  if docker exec "$scratch" psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc 'select 1' >/dev/null 2>&1; then break; fi
  sleep 1
done
scratch_exec pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error <"$dump"

echo "==> Row counts: backup vs live"
row_counts scratch_exec >"$work/backup.counts"
row_counts live_exec >"$work/live.counts"
tables=$(wc -l <"$work/backup.counts")
diffs=0
printf '%-40s %12s %12s\n' TABLE BACKUP LIVE
while read -r t n; do
  live_n="$(awk -v t="$t" '$1 == t { print $2 }' "$work/live.counts")"
  mark="OK"
  if [[ "$n" != "${live_n:-missing}" ]]; then mark="DIFF"; diffs=$((diffs + 1)); fi
  printf '%-40s %12s %12s  %s\n' "$t" "$n" "${live_n:-missing}" "$mark"
done <"$work/backup.counts"

echo
echo "==> Restore test passed: $tables tables restored, $diffs differ from live."
if (( diffs > 0 )); then
  echo "    A difference is normal for tables written since the backup was taken (news, audit log, sessions)."
fi
echo "    Delete the key file from this server now: rm -f $KEY"
