#!/usr/bin/env bash
# Pull the latest code from GitHub and restart. Run on the server:
#   bash /opt/sublimatique/deploy/update.sh
set -euo pipefail
cd /opt/sublimatique
git pull --ff-only
npm ci
npm run build
sudo systemctl restart sublimatique
sleep 2
curl -fsS http://localhost:3000/api/health && echo "  ← updated and running"
