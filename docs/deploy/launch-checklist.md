# Go-live checklist: staff data entry (deployment step D6)

Tick each item with the owner before staff start entering data. Record the date and who checked it in `history.md`.

## Server and HTTPS
- [ ] `https://api.mbbspathfinder.com/health` returns `{"status":"ok",...}` with a valid certificate (no browser warning)
- [ ] `https://mbbspathfinder.com` loads from the VPS (`web` service) with a valid certificate; `https://www.mbbspathfinder.com` redirects to it
- [ ] Postgres and Redis are not reachable from outside (`nc -zv <VPS-IP> 5432` and `6379` fail from a laptop)
- [ ] SSH: password login and root login are refused (`server-setup.sh --lock-ssh` done); `ssh deploy@<VPS-IP>` with a key works
- [ ] `ufw status` shows only 22, 80 and 443

## App
- [ ] Staff login works from `https://mbbspathfinder.com` (admin), and the session cookie is `Secure; HttpOnly`
- [ ] `GET /site/config` shows `"publicLaunched": false`, and the website shows "coming soon" on public pages
- [ ] The first admin's password was changed after the first login; EDITOR and COUNSELLOR accounts exist for the staff
- [ ] Starting data is loaded: states and countries, 287 foreign colleges (all DRAFT), the NEET years (DRAFT), news sources
- [ ] The news worker ran (the admin news stats show fetches)

## Backups
- [ ] `scripts/backup.sh` ran by hand, and the file is in R2 (`rclone ls r2:brightpath-backups`)
- [ ] The cron job is installed (`/etc/cron.d/brightpath`), and the next morning `/var/log/brightpath/backup.log` shows a nightly run
- [ ] **A test restore was done** (`restore.sh ... --key`) and every table shows OK
- [ ] The age private key is in the owner's password manager and **not** on the server (`ls /tmp`)
- [ ] Hostinger's own VPS backups are switched on (extra layer)

## Monitoring
- [ ] UptimeRobot monitors exist for the API `/health` (keyword) and the website, and a test alert was received (`dc stop api`, wait, `dc start api`)
- [ ] Grafana Cloud receives metrics (`node_load1`) and logs (`{project="brightpath"}`)
- [ ] The 7 alert rules from the runbook (section 3.4) exist, and the "No recent backup" rule shows the expected state
- [ ] The dashboards are imported (Node Exporter Full, cAdvisor, BrightPath)

## Owner holds
- [ ] The admin email and password
- [ ] A copy of `deploy/.env` and `deploy/.env.backup` (password manager)
- [ ] The age private key (`brightpath-backup.key`)
- [ ] Logins for Hostinger, Cloudflare (R2), Grafana Cloud and UptimeRobot
- [ ] This runbook: `docs/deploy/runbook.md`
