# Publish for free — no credit card

Three free services, none needs a card:

| Part | Service | Free allowance |
| --- | --- | --- |
| Website + admin | **Render** | Free web service, HTTPS, auto-deploy from GitHub. Sleeps after 15 min idle (see step 5) |
| Database | **Turso** | 5 GB SQLite database |
| Jersey images | **Supabase Storage** | 1 GB, up to 50 MB per file |

Tip: keep **Optimise for web** switched on in the admin upload box. A 30–60 MB PNG becomes a sharp 2400 px WebP of about 0.2–3 MB, so 1 GB holds hundreds of jerseys. Keep your print originals on your computer.

You need the project on GitHub first (Render deploys from it).

## 1. Turso — database (5 min)

1. Sign up at **https://app.turso.tech** with GitHub.
2. **Create database** → name `sublimatique`, location closest to you (e.g. Singapore / `aws-ap-southeast-1` if offered).
3. On the database page copy:
   - **Database URL** — looks like `libsql://sublimatique-<you>.turso.io`
   - **Create token** → **Read & Write**, no expiration → copy the token (`eyJ...`).

## 2. Supabase — image storage (5 min)

1. Sign up at **https://supabase.com** with GitHub → **New project** → name `sublimatique`, region **Southeast Asia (Singapore)**, any database password (save it somewhere).
2. When it's ready: **Project Settings → Data API**: copy the **Project URL** (`https://<id>.supabase.co`).
3. **Project Settings → API Keys**: copy the **secret** key (`sb_secret_...`) — or on older projects the **service_role** key. Keep it private; it goes only into Render.
   (The app creates a public bucket called `jerseys` by itself.)

## 3. Render — website (5 min)

1. Sign up at **https://render.com** with GitHub (no card).
2. **New → Blueprint** → pick your `sublimatique-catalog` repository. Render reads `render.yaml`.
3. Fill in the values it asks for:
   - `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` — from step 1
   - `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` — from step 2
   - `ADMIN_PASSWORD` — your admin password (min 10 characters)
   - `PUBLIC_WHATSAPP` — optional, e.g. `60123456789` (leave empty to hide)
4. **Apply**. The first build takes ~3–5 minutes. Your site: `https://sublimatique.onrender.com` (or similar — shown at the top of the service page).
5. Admin: `https://<your-site>.onrender.com/admin`, username `admin`.

Every `git push` to GitHub redeploys automatically. Your data is safe across redeploys because it lives in Turso and Supabase.

## 4. Optional: add demo jerseys

Render dashboard → your service → **Shell** is a paid feature, so instead run it from your Mac with the same values:

```sh
cd ~/Downloads/SublimatiqueCatalog
DB_CLIENT=turso TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... \
STORAGE=supabase SUPABASE_URL=... SUPABASE_SERVICE_KEY=... \
npm run db:seed:demo
```

The same works for `npm run import:telegram`.

## 5. Keep it awake (recommended, free)

Render's free service sleeps after 15 minutes without visitors; the next visitor waits about a minute. To prevent that:

1. Sign up at **https://cron-job.org** (free, no card).
2. **Create cronjob** → URL `https://<your-site>.onrender.com/api/health` → every **10 minutes** → Save.

The health check also touches Supabase once a day, so the free Supabase project isn't paused for inactivity.

## Own domain later

Render → service → **Settings → Custom Domains** → add e.g. `catalog.sublimatique.co` and follow the DNS instructions. Then set `PUBLIC_BASE_URL=https://catalog.sublimatique.co` in Render's Environment tab.
