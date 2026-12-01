# Deploy

The production stack for one server (website and backend together): Hostinger VPS now, and the same files on an AWS host later. The step-by-step server runbook is in `docs/deploy/runbook.md`.

| File | What it is |
|---|---|
| `docker-compose.prod.yml` | Postgres, Redis, a one-shot `migrate`, `api`, `worker`, `web` (the website) and Caddy (HTTPS). Only Caddy has ports open (80/443). |
| `Caddyfile` | HTTPS with automatic Let's Encrypt certificates: `SITE_HOST` → website, `www.SITE_HOST` → redirect, `API_HOST` → API. |
| `frontend.Dockerfile` (+ `.dockerignore`) | The website image, built from `../frontend` (kept here so `frontend/` stays the frontend developer's). The public API address is built in at build time. |
| `env.prod.example` | Every setting, with notes. Copy it to `deploy/.env` on the server; that file is never committed. |
| `scripts/deploy.sh` | Pull, build both images, start (migrations first), and wait until the API and the website both answer. |
| `../backend/Dockerfile` | One image for `api`, `worker` and `migrate`. |
| `scripts/server-setup.sh` | One-time setup of a fresh Ubuntu 24.04 VPS (updates, Docker, firewall, fail2ban, swap, `deploy` user); `--lock-ssh` afterwards. |
| `scripts/backup.sh` | Nightly encrypted (age) database backup to R2 with rclone; writes backup status for Grafana. |
| `scripts/restore.sh` | Test restore into a throwaway database with row-count check, or `--into-live` (asks you to type `RESTORE LIVE`). |
| `backup.env.example` | Backup settings; copy to `deploy/.env.backup`. |
| `cron/` | The nightly backup cron entry and its logrotate file. |
| `alloy/config.alloy` | Grafana Alloy agent (compose profile `monitoring`): server and container metrics, backup status and logs to Grafana Cloud. |
| `alloy/brightpath-dashboard.json` | Grafana dashboard to import (backup age, disk, memory, errors). |

How to run the server, set up backups and monitoring, and what to do when something breaks: [`docs/deploy/runbook.md`](../docs/deploy/runbook.md). Moving to AWS later: [`docs/deploy/move-to-aws.md`](../docs/deploy/move-to-aws.md). Before staff start: [`docs/deploy/launch-checklist.md`](../docs/deploy/launch-checklist.md).

## Try it locally

```bash
cd deploy
cp env.prod.example .env
# edit .env: SITE_HOST=brightpath.localhost, API_HOST=api.brightpath.localhost, CORS_ORIGIN=https://brightpath.test (production refuses localhost origins), and long test secrets
docker compose -f docker-compose.prod.yml --env-file .env up -d --build
curl -k https://api.brightpath.localhost/health   # Caddy uses its own local certificate for *.localhost
curl -k https://brightpath.localhost/
docker compose -f docker-compose.prod.yml --env-file .env down -v   # -v deletes the test data
```

## One-off commands on the server

```bash
cd /opt/brightpath/deploy
docker compose -f docker-compose.prod.yml --env-file .env exec api bun run db:seed
docker compose -f docker-compose.prod.yml --env-file .env exec api bun run admin:bootstrap
docker compose -f docker-compose.prod.yml --env-file .env logs -f api worker
```
