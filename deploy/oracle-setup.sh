#!/usr/bin/env bash
# One-time setup of the Sublimatique catalog on an Ubuntu server
# (tested target: Oracle Cloud Always Free, Ubuntu 22.04/24.04, ARM or AMD).
#
# Usage (on the server):
#   curl -fsSL https://raw.githubusercontent.com/<you>/sublimatique-catalog/main/deploy/oracle-setup.sh -o setup.sh
#   bash setup.sh git@github.com:<you>/sublimatique-catalog.git [your-domain.com]
#
# Without a domain, the site is served at https://<server-ip>.sslip.io
set -euo pipefail

REPO_URL="${1:?Usage: bash setup.sh <git repo url> [domain]}"
DOMAIN="${2:-}"
APP_DIR=/opt/sublimatique
APP_USER=sublimatique

echo "==> Installing system packages"
sudo apt-get update -y
sudo apt-get install -y curl git ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https iptables-persistent

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".").map(Number).reduce((a,v,i)=>a+v*[1e6,1e3,1][i],0)')" -lt 22013000 ]; then
  echo "==> Installing Node.js 22"
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

if ! command -v caddy >/dev/null; then
  echo "==> Installing Caddy (automatic HTTPS)"
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | sudo gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo apt-get update -y
  sudo apt-get install -y caddy
fi

echo "==> Opening ports 80 and 443 in the server firewall"
for port in 80 443; do
  sudo iptables -C INPUT -p tcp --dport "$port" -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 5 -p tcp --dport "$port" -j ACCEPT
done
sudo netfilter-persistent save

echo "==> Creating app user and folder"
id "$APP_USER" >/dev/null 2>&1 || sudo useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"
sudo mkdir -p "$APP_DIR"
sudo chown "$USER":"$USER" "$APP_DIR"

if [ ! -d "$APP_DIR/.git" ]; then
  if [[ "$REPO_URL" == git@* ]] && [ ! -f ~/.ssh/id_ed25519 ]; then
    ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519 -C "sublimatique-server" >/dev/null
    echo
    echo "Add this key to GitHub: repo → Settings → Deploy keys → Add deploy key (read-only):"
    echo
    cat ~/.ssh/id_ed25519.pub
    echo
    read -r -p "Press Enter once the deploy key is added... "
  fi
  ssh-keyscan github.com >> ~/.ssh/known_hosts 2>/dev/null || true
  git clone "$REPO_URL" "$APP_DIR"
fi

cd "$APP_DIR"
echo "==> Installing dependencies and building the website"
npm ci
npm run build

if [ -z "$DOMAIN" ]; then
  IP="$(curl -fsS https://api.ipify.org)"
  DOMAIN="${IP//./-}.sslip.io"
fi

if [ ! -f .env ]; then
  echo "==> Creating .env (choose the admin login)"
  npm run setup
  sed -i \
    -e "s|^NODE_ENV=.*|NODE_ENV=production|" \
    -e "s|^CLIENT_ORIGIN=.*|CLIENT_ORIGIN=https://$DOMAIN|" \
    .env
  printf '\nPUBLIC_BASE_URL=https://%s\nTRUST_PROXY=1\n' "$DOMAIN" >> .env
fi
mkdir -p data uploads
sudo chown -R "$APP_USER":"$APP_USER" data uploads .env

echo "==> Creating the system service"
sudo tee /etc/systemd/system/sublimatique.service >/dev/null <<UNIT
[Unit]
Description=Sublimatique catalog
After=network.target

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR
Environment=NODE_ENV=production
ExecStart=$(command -v node) server/index.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now sublimatique
sudo systemctl restart sublimatique

echo "==> Configuring HTTPS for $DOMAIN"
sudo tee /etc/caddy/Caddyfile >/dev/null <<CADDY
$DOMAIN {
  encode gzip
  request_body {
    max_size 700MB
  }
  reverse_proxy localhost:3000
}
CADDY
sudo systemctl reload caddy || sudo systemctl restart caddy

sleep 3
if curl -fsS http://localhost:3000/api/health >/dev/null; then
  echo
  echo "Done! Your catalog:  https://$DOMAIN"
  echo "Admin dashboard:     https://$DOMAIN/admin"
  echo "(HTTPS can take a minute to activate the first time.)"
else
  echo "The app did not start. Check: sudo journalctl -u sublimatique -n 50"
  exit 1
fi
