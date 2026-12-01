# Moving from Hostinger to AWS

The plan is to run on a Hostinger VPS while staff enter the college data, then move to AWS. The move is small because:
- all the data is in Postgres, and there are no uploaded files (imports are not kept and images are URLs)
- Redis holds only queues, counters and cache, all rebuilt by themselves
- the same Docker images (API and website) and `deploy/` files run on any Linux host

## Target (choose before starting)
| Option | What | When |
|---|---|---|
| **A. One EC2 instance with this same compose stack** (recommended first step) | t3.large or t4g.large (ARM needs `docker build` on the instance), Ubuntu 24.04, an Elastic IP, a security group allowing 22 from the office plus 80 and 443 | Same setup as today; quickest move |
| B. Managed services | RDS Postgres 17 + ElastiCache Redis + ECS/Fargate or EC2 for api/worker + ALB with ACM | Later, if the team wants AWS to run the database (backups, failover) |

For option B, point `DATABASE_URL` and `REDIS_URL` at RDS/ElastiCache and remove the `postgres`/`redis` services. Restore into RDS with `pg_restore` from a machine in the VPC.

## Steps (option A)
1. **A day before:** in Hostinger DNS, lower the TTL of the `@`, `www` and `api` records to 300 seconds.
2. **Build the new host:** follow runbook sections 1.2–1.4 on the EC2 instance. Use the **same** `deploy/.env` secrets (copied from the password manager) and the same `.env.backup` and rclone config. Do not run the seed or the loaders. Set `INSTANCE_NAME=aws-ec2` for Grafana.
   - Caddy cannot get a certificate yet (DNS still points at Hostinger). That's expected.
   - To test before switching, put the EC2 IP for `mbbspathfinder.com` and `api.mbbspathfinder.com` in your own hosts file.
3. **Announce an edit freeze** to staff (about 30 minutes).
4. **On Hostinger:** `dc stop worker api`, then `deploy/scripts/backup.sh` (a fresh backup goes to R2).
5. **On AWS:** `deploy/scripts/restore.sh r2:brightpath-backups/daily/<newest> --key /tmp/k --into-live`. Then run the test-restore form against the same file, and compare its row counts with the Hostinger counts (`dc exec postgres psql ...`).
6. **Switch DNS:** change the `@`, `www` and `api` A records to the EC2 Elastic IP (the website and the API move together). Within about 5 minutes Caddy on EC2 gets the certificates.
7. **Check:** `https://api.mbbspathfinder.com/health` returns 200, a staff login works, and Grafana shows `instance="aws-ec2"` (update the alert queries from `hostinger-vps`). UptimeRobot stays green.
8. **Undo plan:** if anything is wrong, point DNS back to Hostinger and start `api` and `worker` there. Nothing on Hostinger was deleted.
9. **After a week without problems:** take a final Hostinger snapshot, then cancel the VPS. Raise the DNS TTL back to 3600.

Staff sessions are stored in the database, so they carry over with the restore; anyone who was logged out just logs in again.
