#!/usr/bin/env bash
# Back up the database and uploaded images into ~/backups (keeps the last 14).
#   bash /opt/sublimatique/deploy/backup.sh
# Daily at 3am:  (crontab -l; echo "0 3 * * * bash /opt/sublimatique/deploy/backup.sh") | crontab -
set -euo pipefail
cd /opt/sublimatique
mkdir -p ~/backups
stamp="$(date +%Y%m%d-%H%M)"
# Consistent SQLite copy even while the app is running
sudo -u sublimatique node -e "const {DatabaseSync}=require('node:sqlite');new DatabaseSync('data/sublimatique.db').exec(\"VACUUM INTO '/tmp/sublimatique-$stamp.db'\")" 2>/dev/null
sudo tar czf ~/backups/sublimatique-"$stamp".tgz -C /tmp "sublimatique-$stamp.db" -C /opt/sublimatique uploads
sudo rm -f /tmp/sublimatique-"$stamp".db
ls -1t ~/backups/sublimatique-*.tgz | tail -n +15 | xargs -r rm -f
echo "Backup saved: ~/backups/sublimatique-$stamp.tgz"
