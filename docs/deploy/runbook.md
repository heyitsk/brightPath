# BrightPath server runbook

The website (frontend) and the backend run together on one Hostinger KVM VPS (Ubuntu 24.04) with Docker Compose, behind one Caddy that handles HTTPS for both. Everything lives in `/opt/brightpath`, the commands run as the `deploy` user, and the files are in `deploy/`.

| Address | What | Hosted on |
|---|---|---|
| `https://mbbspathfinder.com` (`www` redirects here) | Website and staff admin (frontend, `web` service) | This VPS, behind Caddy |
| `https://api.mbbspathfinder.com` | API (`api` service; `worker` runs alongside) | This VPS, behind Caddy |

**Shortcut used below:**
```bash
cd /opt/brightpath/deploy
alias dc='docker compose -f docker-compose.prod.yml --env-file .env'
```
The scripts in `deploy/scripts/` ignore any `POSTGRES_*`, `REDIS_PASSWORD`, `API_HOST`, `SITE_HOST` or `COMPOSE_PROFILES` variable exported in your shell. They always use `deploy/.env`. The `dc` alias does not, so never export those variables in the server's shell.

---

## 1. First-time setup (once)

### 1.1 DNS (Hostinger → Domains → mbbspathfinder.com → DNS)
Everything points at the VPS. Delete Hostinger's default parking records for `@` and `www` first, then add:

| Type | Name | Value | TTL |
|---|---|---|---|
| A | `@` | the VPS IP | 3600 |
| A | `www` | the VPS IP (or CNAME `www` → `mbbspathfinder.com`) | 3600 |
| A | `api` | the VPS IP | 3600 |

Check with `dig +short mbbspathfinder.com www.mbbspathfinder.com api.mbbspathfinder.com`: all three must print the VPS IP before the first deploy, or Caddy cannot get the HTTPS certificates.

There is nothing to configure elsewhere for the website. Its two addresses are set in `deploy/.env`: `SITE_HOST` (the website) and `API_HOST` (the API). The API address is built into the website's browser code during `deploy.sh`, and the website's server talks to the API inside Docker (`http://api:4000`).

### 1.2 Prepare the server
```bash
# from your machine, as root, with the password Hostinger gave (or your key if you added it in the panel)
scp deploy/scripts/server-setup.sh root@<VPS-IP>:/root/
ssh root@<VPS-IP> 'bash /root/server-setup.sh'
```
It installs updates, Docker, the firewall (SSH, 80 and 443 only), fail2ban, automatic security updates, age, rclone, 2 GB of swap and the `deploy` user. It also creates `/opt/brightpath`, `/var/backups/brightpath`, `/var/lib/brightpath-metrics` and `/var/log/brightpath`. It is safe to run again.

If root had no SSH key, add yours to the deploy user: `ssh-copy-id deploy@<VPS-IP>`. Then confirm `ssh deploy@<VPS-IP>` works.

### 1.3 Code and settings (as `deploy`)
```bash
ssh deploy@<VPS-IP>
git clone https://github.com/heyitsk/brightPath.git /opt/brightpath   # the repo is public; if it becomes private, use a read-only deploy key
cd /opt/brightpath/deploy
cp env.prod.example .env && chmod 600 .env
nano .env    # SITE_HOST=mbbspathfinder.com, API_HOST=api.mbbspathfinder.com, CORS_ORIGIN=https://mbbspathfinder.com,https://www.mbbspathfinder.com,
             # ACME_EMAIL, NEWS_CONTACT_EMAIL, and new secrets: openssl rand -hex 32 (one per secret)
```
Save a copy of `.env` in the owner's password manager. Without it the database password is lost.

### 1.4 First deploy
```bash
/opt/brightpath/deploy/scripts/deploy.sh
```
The script builds both images (API and website), runs the migrations, starts everything, and waits until `https://api.mbbspathfinder.com/health` and `https://mbbspathfinder.com/` both answer. Caddy gets the HTTPS certificates on the first request; this needs the three A records to be live already.

### 1.5 Starting data
```bash
dc exec api bun run db:seed                       # states, countries, news sources (safe to repeat)
dc restart worker                                 # first time only: the worker schedules news sources at start
dc exec -e ADMIN_BOOTSTRAP_EMAIL=owner@example.com -e ADMIN_BOOTSTRAP_PASSWORD='a-long-password' api bun run admin:bootstrap
```
NEET figures and the foreign college list are uploaded from the owner's machine:
```bash
scp -r data-inbox/neet-ready "College-List-by-Country (3).xlsx" deploy@<VPS-IP>:/tmp/
docker cp /tmp/neet-ready brightpath-prod-api-1:/tmp/neet-ready
docker cp "/tmp/College-List-by-Country (3).xlsx" brightpath-prod-api-1:/tmp/colleges.xlsx
dc exec api bun run scripts/load-neet-data.ts /tmp/neet-ready
dc exec api bun run scripts/load-colleges.ts /tmp/colleges.xlsx --dry-run
dc exec api bun run scripts/load-colleges.ts /tmp/colleges.xlsx
```
Everything arrives as a draft. Then log in at `https://mbbspathfinder.com/admin`, change the admin password, create EDITOR and COUNSELLOR accounts, and enter the exchange rates.

### 1.6 Lock SSH (after `ssh deploy@<VPS-IP>` works with your key)
```bash
sudo bash /opt/brightpath/deploy/scripts/server-setup.sh --lock-ssh
```
This turns off password and root login. It refuses to run if the deploy user has no key. Keep your current session open and test a new login from another terminal before closing it.

---

## 2. Backups

Every night at 02:30 IST, the database is dumped, **encrypted with age**, and uploaded to Cloudflare R2. The settings are in `deploy/.env.backup`.

| Folder | Kept for |
|---|---|
| `daily/` | 8 days |
| `weekly/` (Sundays) | 5 weeks |
| `monthly/` (1st of the month) | 6 months |

The newest 3 copies are also kept on the server in `/var/backups/brightpath`.

### 2.1 Set up (once)
1. **The encryption key, on the owner's computer, not the server:** run `age-keygen -o brightpath-backup.key`. Store that file in the password manager. Without it no backup can be read. Copy the `age1...` public key it prints.
2. **Cloudflare R2:** Cloudflare dashboard → R2 → create bucket `brightpath-backups`. Then *Manage API tokens* → create a token with **Object Read & Write** on that bucket only. Note the Access Key ID, the Secret and the S3 endpoint (`https://<account-id>.r2.cloudflarestorage.com`).
3. **On the server, as deploy:**
   ```bash
   rclone config create r2 s3 provider=Cloudflare access_key_id=<KEY> secret_access_key=<SECRET> \
     endpoint=https://<account-id>.r2.cloudflarestorage.com acl=private no_check_bucket=true
   cd /opt/brightpath/deploy && cp backup.env.example .env.backup && chmod 600 .env.backup
   nano .env.backup        # BACKUP_REMOTE=r2:brightpath-backups, BACKUP_AGE_RECIPIENT=age1...
   scripts/backup.sh       # first run by hand; should end with "done"
   rclone ls r2:brightpath-backups
   sudo cp cron/brightpath.cron /etc/cron.d/brightpath
   sudo cp cron/brightpath.logrotate /etc/logrotate.d/brightpath
   ```
4. **Extra layer (optional):** in Hostinger's VPS panel, turn on automatic weekly backups or snapshots. These are a whole-server copy held by Hostinger, not a replacement for the R2 backups.

Logs are in `/var/log/brightpath/backup.log`. Grafana alerts if no backup succeeds for 26 hours (section 3).

### 2.2 Test a restore (monthly, and before staff start)
```bash
scp brightpath-backup.key deploy@<VPS-IP>:/tmp/k     # the private key, only for the test
cd /opt/brightpath/deploy
rclone lsf r2:brightpath-backups/daily | tail -1     # pick the newest
scripts/restore.sh r2:brightpath-backups/daily/<file> --key /tmp/k
rm -f /tmp/k
```
This restores into a **throwaway** database and prints the row count per table next to live. Differences are normal only for tables written since the backup (news, audit log, sessions). Note the date and result in `history.md`.

### 2.3 Real restore (data lost or damaged)
```bash
scripts/restore.sh r2:brightpath-backups/daily/<file> --key /tmp/k --into-live
```
You must type `RESTORE LIVE`. The script stops the api and worker, replaces the database with the backup, starts them again and checks `/health`. **Everything written after the backup is lost**, so pick the newest good backup. Delete `/tmp/k` afterwards.

---

## 3. Monitoring

| What | Tool | Alerts |
|---|---|---|
| Is the site up? (checked from outside) | UptimeRobot (free) | email when `/health` fails |
| Server and container metrics, logs, backup status | Grafana Cloud (free) via the Alloy agent | email from Grafana alert rules |

### 3.1 UptimeRobot (once)
At uptimerobot.com → *New monitor*:
- **Type Keyword**, URL `https://api.mbbspathfinder.com/health`, keyword `"status":"ok"`, alert when the keyword is *not* found, interval 5 minutes.
- **Type HTTP(s)**, URL `https://mbbspathfinder.com`, interval 5 minutes (the website runs on this server too, so this checks the `web` service).

Set alert contacts to the owner's email. Test it once with `dc stop api`: you should get an email within about 10 minutes. Then `dc start api`.

### 3.2 Grafana Cloud (once)
1. Sign up at grafana.com (free plan). Create a stack in the region nearest India (e.g. Mumbai, `prod-ap-south-1`, if offered).
2. My Account → the stack → **Prometheus** → *Details*: copy the **Remote Write URL** and the **Username** (a number). Do the same for **Loki** (its URL ends in `/loki/api/v1/push`).
3. *Access Policies* → create a policy with scopes `metrics:write` and `logs:write`, then add a token. Copy it (it starts with `glc_`).
4. On the server, uncomment and fill in the monitoring block in `deploy/.env`: `COMPOSE_PROFILES=monitoring`, `INSTANCE_NAME=hostinger-vps`, the two URLs and usernames, `GRAFANA_CLOUD_API_KEY`, and `BACKUP_METRICS_DIR=/var/lib/brightpath-metrics`.
5. Run `scripts/deploy.sh`. The `alloy` container starts. Check `dc logs alloy`: errors about udev or `/dev/kmsg` are harmless. Data appears in Grafana within about 2 minutes (Explore → metrics `node_load1`, logs `{project="brightpath"}`).

### 3.3 Dashboards
In Grafana: Dashboards → New → Import:
- **1860**, "Node Exporter Full": CPU, RAM, disk and network of the server
- **19792**, "cAdvisor": per-container CPU and memory (or search "cadvisor" for a current one)
- `deploy/alloy/brightpath-dashboard.json` (upload the file): backup age and size, disk space, memory per service, API errors and warnings, recent API error lines

### 3.4 Alert rules (Alerting → Alert rules → New)
Send all of them to a contact point with the owner's email. Use "for" times so a short blip does not page.

| Alert | Query | Condition | For |
|---|---|---|---|
| Disk almost full | `100 * (1 - node_filesystem_avail_bytes{instance="hostinger-vps",mountpoint="/"} / node_filesystem_size_bytes{instance="hostinger-vps",mountpoint="/"})` | > 80 | 10m |
| Memory high | `100 * (1 - node_memory_MemAvailable_bytes{instance="hostinger-vps"} / node_memory_MemTotal_bytes{instance="hostinger-vps"})` | > 90 | 10m |
| No recent backup | `time() - brightpath_backup_last_success_timestamp_seconds{instance="hostinger-vps"}` | > 93600 (26 h) | 0m |
| Backup failed | `brightpath_backup_last_failure_timestamp_seconds > brightpath_backup_last_success_timestamp_seconds` | is true (= 1) | 0m |
| Container restarting | `sum by (container_label_com_docker_compose_service) (changes(container_start_time_seconds{instance="hostinger-vps"}[15m]))` | > 3 | 0m |
| API errors | Loki: `sum(count_over_time({project="brightpath", service=~"api|worker", level=~"50|60"}[5m]))` | > 10 | 0m |
| Metrics stopped arriving | `absent_over_time(node_load1{instance="hostinger-vps"}[10m])` | = 1 | 0m |

The last rule catches Alloy itself stopping. UptimeRobot catches the whole server going down.

---

## 4. Everyday tasks

| Task | Command |
|---|---|
| Deploy the latest `main` | `/opt/brightpath/deploy/scripts/deploy.sh` |
| Roll back | `cd /opt/brightpath && git log --oneline -5`, then `git checkout <good-commit>`, then `SKIP_PULL=1 deploy/scripts/deploy.sh`. Afterwards `git checkout main` before the next normal deploy. A migration that already ran is **not** undone; if one is the problem, restore a backup (2.3). |
| Status | `dc ps` |
| Logs | `dc logs -f --tail=100 api worker web` (or Grafana → Explore → Loki) |
| Restart one service | `dc restart api` (or `worker`, `web`, `caddy`) |
| Open a database shell | `dc exec postgres psql -U brightpath -d brightpath` |
| Add a staff user | in the website's admin (Users), as an ADMIN |
| Lost the only admin | `dc exec -e ADMIN_BOOTSTRAP_EMAIL=... -e ADMIN_BOOTSTRAP_PASSWORD=... api bun run admin:bootstrap` (it only creates an admin when no active one exists; otherwise reset the password from another ADMIN account) |
| Open the public website | an ADMIN sets the setting `site.publicLaunched` to `true` (`PUT /admin/settings/site.publicLaunched`) |
| Free disk space | `docker system df`, then `docker image prune -f && docker builder prune -f` (never `docker volume prune`: the volumes hold the database) |

**Never** add `ports:` to `postgres` or `redis` in the compose file. Docker opens published ports past the ufw firewall.

## 5. Problems

| Symptom | Check |
|---|---|
| `/health` fails, UptimeRobot alert | `dc ps`. Is `api` restarting? Then `dc logs --tail=100 api`. A startup error lists every bad setting in `.env`. Database down: `dc logs postgres`. |
| `migrate` exited 1 on deploy | `dc logs migrate`. If it says *authentication failed*, the password in `.env` does not match the one the database was created with: put the original back from the password manager. |
| HTTPS certificate error | `dc logs caddy`. Usually the `api` A record does not point at this server yet, or port 80/443 is blocked. |
| Staff cannot log in from the website | `CORS_ORIGIN` must list exactly `https://mbbspathfinder.com` and `https://www.mbbspathfinder.com`. |
| Website down but `/health` fine | `dc ps web`, `dc logs --tail=100 web`. A website that shows errors on every page usually means the API address built into it is wrong: check `API_HOST` and run `deploy.sh` again (it rebuilds the website). |
| Enquiry emails or Sheet rows not arriving | `dc logs --tail=100 worker \| grep -i enquiry`. "Not set up yet" names the missing setting; a 4xx from Resend or Google means a wrong key, an unverified sender or a Sheet not shared with the service account (section 7). |
| Disk alert | `df -h`, `docker system df`, `du -sh /var/backups/brightpath`, then free space as in section 4 |
| Can't SSH in | Hostinger panel → VPS → Browser terminal (console). Log in there, fix `/etc/ssh/sshd_config.d/00-brightpath.conf` or `~deploy/.ssh/authorized_keys`. |

## 6. Rotating secrets

| Secret | How |
|---|---|
| Postgres password | `dc exec postgres psql -U brightpath -d brightpath -c "ALTER ROLE brightpath PASSWORD 'NEW'"`, then put `NEW` in `.env` and run `deploy.sh` |
| Redis password | change `REDIS_PASSWORD` in `.env`, then `deploy.sh`. Queued news jobs are rebuilt automatically. |
| `IP_HASH_SALT` | avoid changing it: hashes stored with the old salt stop matching |
| `UNLOCK_TOKEN_SECRET` | `openssl rand -hex 32`, put it in `.env`, `deploy.sh`. Finder unlock links already given to students stop working; they unlock again by sending the form |
| `RESEND_API_KEY` | create a new key in Resend, put it in `.env`, `deploy.sh`, then delete the old key |
| Google service account key | add a new JSON key to the service account, put it in `.env` (base64), `deploy.sh`, then delete the old key in Google Cloud |
| Grafana token | create a new token in Grafana Cloud, put it in `.env`, `deploy.sh`, then delete the old token |
| R2 key | create a new token, `rclone config update r2 access_key_id=... secret_access_key=...`, then delete the old one |
| Backup key (age) | a new key pair; put the new public key in `.env.backup`. **Keep the old private key**, because the existing backups need it. |

## 7. Enquiry email and Google Sheet

Enquiries are always saved. Each one has two deliveries: an alert email to the counsellors (Resend) and a row in the counsellors' Google Sheet. A channel whose settings are missing is **"not set up yet"**: its deliveries wait as `PENDING` and use no retries. Once the settings are filled in and `deploy.sh` is run, the worker's sweep (every 10 minutes) sends everything that was waiting. Nothing needs to be re-entered.

### 7.1 Email (Resend, once)

1. Create a Resend account for the client. **Domains → Add domain** → `mbbspathfinder.com` (or the brand domain, Q-2).
2. Add the DNS records Resend shows (an MX and a TXT for SPF on the `send` subdomain, a TXT for DKIM) in Hostinger → Domains → DNS. Wait until Resend shows the domain as **Verified**.
3. **API Keys → Create** with "Sending access" only. Put it in `deploy/.env` as `RESEND_API_KEY`, and set `EMAIL_FROM`, for example `BrightPath <alerts@mail.mbbspathfinder.com>` (it must be on the verified domain).
4. Run `deploy.sh`. In the admin, an ADMIN sets the site setting `enquiry.alertEmails` to the counsellors' addresses (up to 20). Without at least one address the email channel stays "not set up yet".

Each email carries an idempotency key (`enquiry-<id>`), so a retry never sends a second email.

### 7.2 Google Sheet (service account, once)

1. In the client's Google Cloud console create a project, enable the **Google Sheets API**, then **IAM → Service accounts → Create** (no roles needed). On the account: **Keys → Add key → JSON** and download the file.
2. Create the Sheet in the client's Google Drive, with a tab named `Enquiries` (or set `GOOGLE_SHEET_TAB`). Put this header in row 1: `Enquiry id, Received (IST), Name, Phone, City, From, Score, Category, Rank, Budget, Home state, Wants to study, Countries, Colleges, Searched for, Message, Repeat, Page, Status`.
3. **Share** the Sheet with the service account's address (`…@….iam.gserviceaccount.com`) as **Editor**.
4. In `deploy/.env`: `GOOGLE_SERVICE_ACCOUNT_JSON_B64=$(base64 -w0 key.json)` and `GOOGLE_SHEET_ID` (the part of the Sheet's address between `/d/` and `/edit`). Delete the downloaded key file afterwards. Run `deploy.sh`.

The adapter looks for the enquiry id in column A before adding a row, so a retry never creates a second row. **Deleting old rows from the Sheet is manual** (Q-3): the database is the record.

### 7.3 Checking it works

- `dc logs --tail=50 worker` after a deploy says `enquiry channel ready` or `enquiry channel not set up yet` with the reason, for each channel.
- Send a test enquiry from the website. Within a minute the email arrives and a row appears.
- A delivery is retried 8 times over about 2 hours (429, 5xx, timeouts). A refusal that retrying cannot fix (wrong key, Sheet not shared, sender not verified) marks it `FAILED` at once, with the provider's answer in `lastError`. Fix the setting, then use **Send again** (or **Send all again**) on the admin's failed-deliveries screen.

### 7.4 News alert emails

Uses the same Resend key. An ADMIN puts the addresses in the site setting `news.alertEmails`. They then get an email when a news source breaks or works again, and a summary at 9:00 India time when notices are waiting or sources need attention. Empty setting = no news emails. Alerts raised while email was off are not sent later. `dc logs worker | grep -i "news alert"` shows sends and skips.

### 7.5 A student asks to be erased

An ADMIN opens the enquiry and presses **Anonymise**. All enquiries from that phone are anonymised and the student's Sheet row is blanked by the worker (only the enquiry id and "Anonymised" remain). If the answer says rows were not queued, find the enquiry id in column A of the Sheet and clear that row by hand. Alert emails already sent stay in counsellors' inboxes: ask them to delete it. Enquiries older than `enquiry.retentionMonths` (default 24) are anonymised automatically every day, and their Sheet rows are blanked the same way. The blank rows stay in the Sheet; deleting them is a manual tidy-up (Q-3).

## 8. Phone codes for the College Finder (MSG91 OTP Widget)

While this is on, a student sees the full College Finder list only after entering a 6-digit code sent to their mobile by SMS, and the enquiry is saved only then. It is **off by default**, and while it is off the form works as before. Other call-back forms never ask for a code. Our server calls MSG91; nothing from MSG91 runs in the student's browser.

### 8.1 No DLT registration for now

MSG91 lets an OTP Widget send SMS in India without your own DLT registration, as long as it uses **MSG91's default template and default sender** ([FAQ](https://msg91.com/help/msg91-common-faq-s), [subscription](https://msg91.com/help/sendotp/how-to-integrate-the-new-login-with-otp-widget/msg91-otp-widget-subscription-)). MSG91 says about this setup:
- The SMS does not name the business. It comes from "CInfoS" and says "InfoT Portal" (seen 29 December 2026), so the form explains this under the code box. When the widget uses your own template, remove that line from `frontend/src/components/finder/PhoneCodeForm.tsx`.
- The OTP section shows no logs for it, and the account's own communication limit and price block do not apply. Set the widget's **Monthly Cap** instead.
- It is meant for use until your own template is approved; MSG91 recommends registering with DLT. That needs only a change in the widget later, not in our code.
- Each SMS is charged to the widget's subscription, not the SMS wallet.

### 8.2 The widget (once)

MSG91 dashboard → **OTP** → **Create New Widget**:

| Setting | Value | Why |
|---|---|---|
| Verification type | OTP (not magic link) | the form asks for a code |
| Contact point, primary channel | Mobile number, SMS | |
| OTP length | **6** | the form accepts only 6 digits |
| OTP expiry | **15 minutes** (the shortest allowed) | the site stops accepting a code after 15 minutes |
| Template | MSG91's default | no DLT, see 8.1 |
| Captcha validation | **Off** (it is on by default) | server calls do not support it |
| Invisible OTP, Mobile integration | **Off** | server calls do not support it |
| Country-wise restriction | Allow all | requests come from our server, which may not be in India; the site itself only texts Indian mobile numbers |
| Demo credentials | **Skip. Never add any** | a demo number with a fixed code would open the Finder without an SMS |
| User existence validation | Off | |
| Upgrade → Show details → **Monthly Cap** | the most you want to spend in a month | sending stops when it is reached |

Do not put the widget id in a web page, and do not make a widget **Token**: that is for browser use, and with captcha off anyone holding both could send SMS on your account.

### 8.3 Switching it on

1. In `deploy/.env`: `MSG91_AUTH_KEY` (dashboard → **Authkey**; secret) and `MSG91_WIDGET_ID` (shown on the widget). Both or neither: with only one the API does not start.
2. Run `deploy.sh`.
3. In the admin, an ADMIN sets `finder.phoneOtp` to `true`. It is refused while a key is missing. `finder.phoneOtpDailyLimit` (default 300) is the most SMS in a day for the whole site; when it is used up, nobody can unlock until 24 hours after the first of them.
4. **Test at once with your own phone** on `/college-finder`: search, enter your number, enter the code. The enquiry then shows "Confirmed" in the admin. Mark it as spam or anonymise it afterwards.

To switch off, set `finder.phoneOtp` to `false`; it takes effect straight away. Students who unlocked the list before the switch keep it until their 30 days are over.

### 8.4 Limits and problems

- Per number: one SMS a minute, 4 an hour, 6 a day. Per visitor: 10 an hour, 30 a day. 5 wrong guesses per code. If Redis is down, no SMS is sent.
- `dc logs api | grep -i "phone code"` shows why a code was not sent. Numbers and codes are never logged. `AuthenticationFailure` = wrong auth key; `Invalid Widget Id` = wrong widget id; `Invalid Captcha Token` = captcha is still on; `gave no request id` = Invisible OTP is still on.
- "Phone codes are switched on but cannot be sent" in the admin: the keys were removed from `.env`. The Finder then opens **without** a code.
- To change the auth key: make a new one in MSG91, put it in `.env`, run `deploy.sh`, then delete the old one.
