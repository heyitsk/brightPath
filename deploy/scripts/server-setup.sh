#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 VPS for BrightPath (deployment step D2). Safe to run again.
#
#   sudo bash server-setup.sh              # packages, swap, deploy user, Docker, firewall, folders
#   sudo bash server-setup.sh --lock-ssh   # afterwards: key-only SSH, no root login
#
# --lock-ssh is separate on purpose: check that `ssh deploy@<server>` works with your key first.
# SETUP_DRY_RUN=1 prints what would be done without changing anything.
set -euo pipefail

DEPLOY_USER="deploy"
APP_DIR="/opt/brightpath"
BACKUP_DIR="/var/backups/brightpath"
METRICS_DIR="/var/lib/brightpath-metrics"
SWAP_SIZE="2G"
LOCK_SSH=0
DRY="${SETUP_DRY_RUN:-0}"

for arg in "$@"; do
  case "$arg" in
    --lock-ssh) LOCK_SSH=1 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

log() { printf '\n==> %s\n' "$*"; }
run() {
  if [[ "$DRY" == "1" ]]; then printf '   [dry-run] %s\n' "$*"; else "$@"; fi
}

if [[ "$DRY" != "1" && "$(id -u)" -ne 0 ]]; then
  echo "Run as root: sudo bash $0" >&2
  exit 1
fi
if ! grep -qi '^ID=ubuntu' /etc/os-release; then
  echo "This script is written for Ubuntu (24.04)." >&2
  exit 1
fi

lock_ssh() {
  local keys="/home/$DEPLOY_USER/.ssh/authorized_keys"
  if [[ ! -s "$keys" ]]; then
    echo "Refusing: $keys is missing or empty. Add your SSH public key there first, or you will be locked out." >&2
    exit 1
  fi
  log "Locking SSH: keys only, no root login"
  # sshd uses the FIRST value it reads for each option, and files in sshd_config.d are read in name order.
  # Hostinger's image ships 50-cloud-init.conf with "PasswordAuthentication yes", so ours must sort first.
  local conf="/etc/ssh/sshd_config.d/00-brightpath.conf"
  run rm -f /etc/ssh/sshd_config.d/99-brightpath.conf
  if [[ "$DRY" == "1" ]]; then
    printf '   [dry-run] write %s\n' "$conf"
  else
    cat >"$conf" <<'EOF'
# Written by deploy/scripts/server-setup.sh --lock-ssh
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
EOF
  fi
  run sshd -t
  run systemctl reload ssh
  if [[ "$DRY" != "1" ]] && sshd -T | grep -qiE '^(passwordauthentication|permitrootlogin) yes'; then
    echo "!! sshd still allows password or root login: another file in /etc/ssh/sshd_config.d overrides ours." >&2
    exit 1
  fi
  log "Done. Keep this session open and test 'ssh $DEPLOY_USER@<server>' from another terminal before closing it."
}

if [[ "$LOCK_SSH" == "1" ]]; then
  lock_ssh
  exit 0
fi

export DEBIAN_FRONTEND=noninteractive

log "Updating packages"
run apt-get update -q
run apt-get upgrade -y -q
run apt-get install -y -q ca-certificates curl git gnupg ufw fail2ban unattended-upgrades age rclone jq

log "Automatic security updates"
if [[ "$DRY" == "1" ]]; then
  printf '   [dry-run] enable unattended-upgrades\n'
else
  cat >/etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF
fi

log "Timezone Asia/Kolkata"
run timedatectl set-timezone Asia/Kolkata

log "Swap ($SWAP_SIZE)"
if swapon --show=NAME --noheadings | grep -q .; then
  echo "   swap already present"
else
  run fallocate -l "$SWAP_SIZE" /swapfile
  run chmod 600 /swapfile
  run mkswap /swapfile
  run swapon /swapfile
  if ! grep -q '^/swapfile ' /etc/fstab; then
    if [[ "$DRY" == "1" ]]; then printf '   [dry-run] add /swapfile to /etc/fstab\n'; else echo '/swapfile none swap sw 0 0' >>/etc/fstab; fi
  fi
fi
if [[ "$DRY" == "1" ]]; then
  printf '   [dry-run] vm.swappiness=10\n'
else
  echo 'vm.swappiness=10' >/etc/sysctl.d/99-brightpath.conf
  sysctl -q -p /etc/sysctl.d/99-brightpath.conf
fi

log "User '$DEPLOY_USER'"
if id "$DEPLOY_USER" >/dev/null 2>&1; then
  echo "   user exists"
else
  run adduser --disabled-password --gecos "" "$DEPLOY_USER"
fi
run usermod -aG sudo "$DEPLOY_USER"
if [[ "$DRY" != "1" ]]; then
  install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
  if [[ ! -s "/home/$DEPLOY_USER/.ssh/authorized_keys" && -s /root/.ssh/authorized_keys ]]; then
    install -m 600 -o "$DEPLOY_USER" -g "$DEPLOY_USER" /root/.ssh/authorized_keys "/home/$DEPLOY_USER/.ssh/authorized_keys"
    echo "   copied root's SSH keys to $DEPLOY_USER"
  fi
  # Passwordless sudo, because the account has no password (key login only).
  echo "$DEPLOY_USER ALL=(ALL) NOPASSWD:ALL" >"/etc/sudoers.d/90-$DEPLOY_USER"
  chmod 440 "/etc/sudoers.d/90-$DEPLOY_USER"
else
  printf '   [dry-run] set up ~%s/.ssh and sudoers entry\n' "$DEPLOY_USER"
fi

log "Docker Engine + compose plugin"
if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  echo "   docker already installed: $(docker --version)"
else
  run install -m 0755 -d /etc/apt/keyrings
  run curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  run chmod a+r /etc/apt/keyrings/docker.asc
  codename="$(awk -F= '$1 == "VERSION_CODENAME" { print $2 }' /etc/os-release)"
  if [[ "$DRY" == "1" ]]; then
    printf '   [dry-run] add Docker apt repository for %s\n' "$codename"
  else
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $codename stable" \
      >/etc/apt/sources.list.d/docker.list
  fi
  run apt-get update -q
  run apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
if [[ "$DRY" == "1" ]]; then
  printf '   [dry-run] write /etc/docker/daemon.json (log rotation)\n'
elif [[ ! -f /etc/docker/daemon.json ]]; then
  cat >/etc/docker/daemon.json <<'EOF'
{ "log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "5" } }
EOF
  systemctl restart docker
fi
run usermod -aG docker "$DEPLOY_USER"
run systemctl enable --now docker

log "Firewall: SSH, 80, 443 only"
run ufw default deny incoming
run ufw default allow outgoing
run ufw allow OpenSSH
run ufw allow 80/tcp
run ufw allow 443/tcp
run ufw allow 443/udp
run ufw --force enable
run systemctl enable --now fail2ban

log "Folders"
run install -d -m 755 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR"
run install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$BACKUP_DIR"
run install -d -m 755 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$METRICS_DIR"
run install -d -m 755 -o "$DEPLOY_USER" -g "$DEPLOY_USER" /var/log/brightpath

log "Server setup complete"
cat <<EOF
Next steps (see docs/deploy/runbook.md):
  1. From your machine: ssh $DEPLOY_USER@<server>   (must work before step 5)
  2. git clone the repo into $APP_DIR (read-only deploy key)
  3. cp deploy/env.prod.example deploy/.env, fill it in, chmod 600 deploy/.env
  4. deploy/scripts/deploy.sh
  5. sudo bash deploy/scripts/server-setup.sh --lock-ssh
EOF
