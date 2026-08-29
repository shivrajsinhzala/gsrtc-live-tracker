#!/usr/bin/env bash
# Automated Migration Script: Move ST-Tracker to new Oracle Cloud Ampere A1 (ARM64) instance
# Usage:
#   ./scripts/migrate-server.sh <NEW_SERVER_IP>
# Example:
#   ./scripts/migrate-server.sh 140.238.123.45

set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Error: Missing target server IP."
  echo "Usage: $0 <NEW_SERVER_IP>"
  exit 1
fi

NEW_IP="$1"
OLD_HOST="ubuntu@130.210.21.111"
NEW_HOST="ubuntu@$NEW_IP"
KEY="$HOME/.ssh/st-tracker-deploy"

old_ssh() { ssh -i "$KEY" -o BatchMode=yes -o ConnectTimeout=15 "$OLD_HOST" "$@"; }
new_ssh() { ssh -i "$KEY" -o StrictHostKeyChecking=accept-new -o BatchMode=yes -o ConnectTimeout=15 "$NEW_HOST" "$@"; }

echo "========================================================"
echo "  ST-Tracker — Migration to Oracle Ampere A1 (24GB RAM)"
echo "  Source: $OLD_HOST"
echo "  Target: $NEW_HOST"
echo "========================================================"

# ── 1. Check Connectivity ─────────────────────────────────────
echo "→ [1/7] Testing SSH connection to new server ($NEW_IP)..."
if ! new_ssh "echo 'Connected successfully to $(uname -a)'"; then
  echo "✗ Failed to connect to $NEW_HOST via SSH."
  echo "  Please verify that:"
  echo "  1. The instance is Running in OCI console"
  echo "  2. The VCN Security List allows Ingress on Port 22"
  echo "  3. The public key was pasted properly"
  exit 1
fi
echo "✓ New server reachable."

# ── 2. Provision New Server Environment ────────────────────────
echo "→ [2/7] Installing Node.js 22 LTS (ARM64), PM2, Nginx, Certbot & Swap on new server..."
new_ssh "bash -s" << 'EOF'
set -euo pipefail

# System updates & base packages
sudo apt-get update -y
sudo apt-get install -y curl git ufw rsync gzip build-essential nginx certbot python3-certbot-nginx

# Configure 4GB Swap
if [[ ! -f /swapfile ]]; then
  echo "  Creating 4GB swapfile..."
  sudo fallocate -l 4G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi

# Install Node.js 22 LTS
if ! command -v node &>/dev/null; then
  echo "  Installing Node.js 22 (ARM64)..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
echo "  Node.js $(node -v) / npm $(npm -v) installed."

# Install PM2
if ! command -v pm2 &>/dev/null; then
  echo "  Installing pm2..."
  sudo npm install -g pm2
fi

# Configure UFW firewall
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable || true
EOF
echo "✓ Base packages, firewall, and swap configured."

# ── 3. Optimize & Clean Source Database ────────────────────────
echo "→ [3/7] Cleaning old logs and vacuuming source database before transfer..."
old_ssh "bash -s" << 'EOF'
set -euo pipefail
node -e '
const { DatabaseSync } = require("node:sqlite");
const dbPath = "/home/ubuntu/st-tracker/.data/st-tracker.db";
const db = new DatabaseSync(dbPath);
console.log("  Pruning api_logs and bus_positions older than 7 days...");
const cutoff = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
db.prepare("DELETE FROM api_logs WHERE day < ?").run(cutoff);
db.prepare("DELETE FROM bus_positions WHERE day < ?").run(cutoff);
console.log("  Running VACUUM...");
db.exec("VACUUM");
console.log("  Source DB optimized successfully.");
' || echo "  Optimization note: will transfer as-is."
EOF

# ── 4. Transfer Repository, Secrets & Data ─────────────────────
echo "→ [4/7] Transferring codebase, git keys, .env and database..."
# SSH Keys for GitHub deploy
new_ssh "mkdir -p ~/.ssh && chmod 700 ~/.ssh"
old_ssh "cat ~/.ssh/github_deploy" | new_ssh "cat > ~/.ssh/github_deploy && chmod 600 ~/.ssh/github_deploy"
old_ssh "cat ~/.ssh/github_deploy.pub" | new_ssh "cat > ~/.ssh/github_deploy.pub && chmod 644 ~/.ssh/github_deploy.pub"
old_ssh "cat ~/.ssh/config" | new_ssh "cat > ~/.ssh/config && chmod 600 ~/.ssh/config"

# Clone/Sync repo on new server
new_ssh "bash -s" << 'EOF'
set -euo pipefail
if [[ ! -d ~/st-tracker ]]; then
  git clone git@github.com:shivrajsinhzala/gsrtc-live-tracker.git ~/st-tracker
else
  cd ~/st-tracker && git fetch origin && git reset --hard origin/main
fi
cd ~/st-tracker
npm install --production
mkdir -p ~/st-tracker/.data
EOF

# Transfer .env and database
echo "  Syncing .env..."
old_ssh "cat /home/ubuntu/st-tracker/.env" | new_ssh "cat > /home/ubuntu/st-tracker/.env && chmod 600 /home/ubuntu/st-tracker/.env"

echo "  Syncing .data/ directory..."
old_ssh "tar -czf - -C /home/ubuntu/st-tracker .data" | new_ssh "tar -xzf - -C /home/ubuntu/st-tracker"

# Transfer /var/www/gsrtc static files
echo "  Syncing /var/www/gsrtc..."
new_ssh "sudo mkdir -p /var/www/gsrtc && sudo chown -R ubuntu:ubuntu /var/www/gsrtc"
old_ssh "tar -czf - -C /var/www gsrtc" | new_ssh "tar -xzf - -C /var/www"
new_ssh "sudo chown -R www-data:www-data /var/www/gsrtc"

# ── 5. Transfer SSL & Nginx Configurations ─────────────────────
echo "→ [5/7] Syncing SSL Certificates and Nginx configurations..."
old_ssh "sudo tar -czf - /etc/letsencrypt" | new_ssh "sudo tar -xzf - -C /"
old_ssh "sudo tar -czf - /etc/nginx/sites-available /etc/nginx/sites-enabled" | new_ssh "sudo tar -xzf - -C /"

new_ssh "sudo nginx -t && sudo systemctl reload nginx"
echo "✓ Nginx configured and reloaded."

# ── 6. Start Applications via PM2 ──────────────────────────────
echo "→ [6/7] Starting st-tracker and st-tracker-v2 via PM2..."
new_ssh "bash -s" << 'EOF'
set -euo pipefail
cd /home/ubuntu/st-tracker

# Start st-tracker (Port 8787)
PORT=8787 ALLOWED_ORIGINS="https://tracker.shivrajsinh.in" TRUST_PROXY=1 \
  pm2 start server/proxy.mjs --name st-tracker --cwd /home/ubuntu/st-tracker --time

# Start st-tracker-v2 (Port 8788)
PORT=8788 ALLOWED_ORIGINS="https://beta.shivrajsinh.in" TRUST_PROXY=1 \
  pm2 start v2/server/proxy.mjs --name st-tracker-v2 --cwd /home/ubuntu/st-tracker --time

pm2 save
pm2 startup systemd -u ubuntu --hp /home/ubuntu || true
EOF

# ── 7. Verify Health Checks ───────────────────────────────────
echo "→ [7/7] Verifying health checks on new server..."
sleep 3
if new_ssh "curl -fsS http://127.0.0.1:8787/api/health >/dev/null"; then
  echo "✓ st-tracker (port 8787) is Healthy!"
else
  echo "✗ st-tracker health check failed. Check 'pm2 logs st-tracker'"
fi

if new_ssh "curl -fsS http://127.0.0.1:8788/api/health >/dev/null"; then
  echo "✓ st-tracker-v2 (port 8788) is Healthy!"
else
  echo "✗ st-tracker-v2 health check failed. Check 'pm2 logs st-tracker-v2'"
fi

echo ""
echo "========================================================"
echo "  🎉 MIGRATION READY!"
echo "  New Server IP: $NEW_IP"
echo "========================================================"
echo "Next step: Update your DNS A records to point to $NEW_IP:"
echo "  - tracker.shivrajsinh.in  -> $NEW_IP"
echo "  - beta.shivrajsinh.in     -> $NEW_IP"
echo "  - gsrtc.shivrajsinh.in    -> $NEW_IP"
echo "========================================================"
