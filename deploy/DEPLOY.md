# Publish the catalog for free (Oracle Cloud Always Free)

Result: your catalog online 24/7 at `https://<your-server-ip>.sslip.io` (or your own domain), with the database and uploaded jerseys stored permanently. Cost: RM0.

## 1. Create the free Oracle Cloud account (~10 min)

1. Sign up at **https://www.oracle.com/cloud/free/**. A debit/credit card is needed for identity verification only (virtual/prepaid cards are not accepted). Choose the home region closest to your customers (e.g. **Singapore**) — Always Free servers must live in this region.
2. Stay on the **Free Tier**. Do not click "Upgrade to Pay As You Go".

## 2. Create the server (~10 min)

1. Console → **Compute → Instances → Create instance**.
2. Name: `sublimatique`.
3. Image: **Canonical Ubuntu 24.04**.
4. Shape: **Ampere → VM.Standard.A1.Flex**, 1–2 OCPU, 6–12 GB RAM.
   If it says *out of capacity*, pick **VM.Standard.E2.1.Micro** (also Always Free — 1 GB RAM is enough for this catalog).
5. Networking: keep "Assign a public IPv4 address" on.
6. SSH keys: **Generate a key pair for me** → download the private key (e.g. `ssh-key.key`) to your Mac's Downloads folder.
7. Create. Copy the **Public IP address** when it's running.

### Open the web ports
Instance page → **Subnet** link → **Default Security List** → **Add Ingress Rules**:
- Source CIDR `0.0.0.0/0`, TCP, destination port **80**
- Source CIDR `0.0.0.0/0`, TCP, destination port **443**

## 3. Install the catalog (~10 min)

On your Mac, in Terminal:

```sh
chmod 600 ~/Downloads/ssh-key.key
ssh -i ~/Downloads/ssh-key.key ubuntu@YOUR_SERVER_IP
```

Then on the server:

```sh
curl -fsSL https://raw.githubusercontent.com/YOUR_GITHUB_USER/sublimatique-catalog/main/deploy/oracle-setup.sh -o setup.sh
bash setup.sh git@github.com:YOUR_GITHUB_USER/sublimatique-catalog.git
```

> Private repository? The raw `curl` link needs a public repo. For a private repo, copy the script instead:
> `scp -i ~/Downloads/ssh-key.key ~/Downloads/SublimatiqueCatalog/deploy/oracle-setup.sh ubuntu@YOUR_SERVER_IP:setup.sh`

The script will:
- install Node.js 22 and Caddy (free automatic HTTPS)
- show a **deploy key** → add it on GitHub: repo → Settings → Deploy keys → Add (read-only), then press Enter
- ask you to choose the **admin username and password**
- start the catalog and print its address, e.g. `https://161-118-1-2.sslip.io`

Have your own domain? Point an **A record** to the server IP and run `bash setup.sh <repo> catalog.yourdomain.com`.

## Updating after changes

Push changes to GitHub, then on the server:

```sh
bash /opt/sublimatique/deploy/update.sh
```

## Backups (recommended)

```sh
bash /opt/sublimatique/deploy/backup.sh                                              # one-off
(crontab -l 2>/dev/null; echo "0 3 * * * bash /opt/sublimatique/deploy/backup.sh") | crontab -   # daily 3am
```

## Useful commands

| What | Command |
| --- | --- |
| Status | `sudo systemctl status sublimatique` |
| Logs | `sudo journalctl -u sublimatique -f` |
| Restart | `sudo systemctl restart sublimatique` |
| Add demo jerseys | `cd /opt/sublimatique && sudo -u sublimatique npm run db:seed:demo` |
