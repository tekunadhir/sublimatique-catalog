# Publish for free — no credit card

Two free services, neither needs a card:

| Part | Service | Free allowance |
| --- | --- | --- |
| Website + admin | **Render** | Free web service, HTTPS, auto-deploys from GitHub. Sleeps after 15 min idle (see step 4) |
| Database **and** jersey images | **Supabase** (one project) | Postgres database + 1 GB image storage (max 50 MB per file). Paused after 1 week without activity — step 4 prevents that |

Tip: keep **Optimise for web** on in the admin upload box. A 30–60 MB PNG becomes a sharp 2400 px WebP of about 0.2–3 MB, so 1 GB holds hundreds of jerseys. Keep print originals on your computer.

The code must be on GitHub first (Render deploys from it).

## 1. Supabase — database + images (~5 min)

1. Go to **https://supabase.com** → **Start your project** → **Continue with GitHub**.
2. **New project**:
   - Name: `sublimatique`
   - Database password: click **Generate a password** and **save it** (you need it in step 2).
   - Region: **Southeast Asia (Singapore)**
   - Plan: Free → **Create new project**. Wait ~2 minutes.
3. Copy these three things into a note:
   - **Project URL** — Project Settings → **Data API** → `https://xxxx.supabase.co`
   - **Secret key** — Project Settings → **API Keys** → the **secret** key (`sb_secret_…`), or **service_role** on older projects. Keep private.
   - **Database connection string** — click **Connect** (top of the page) → **Session pooler** → copy the URI. It looks like
     `postgresql://postgres.xxxx:[YOUR-PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres`
     Replace `[YOUR-PASSWORD]` (including the brackets) with the password from step 2.
     Use **Session pooler**, not "Direct connection" — Render's free plan can't reach the direct address.

The app creates its tables and the public `jerseys` image bucket by itself on first start.

## 2. Render — website (~5 min)

1. Go to **https://render.com** → **Get Started** → **GitHub** (no card).
2. **New +** → **Blueprint** → connect GitHub if asked → choose **sublimatique-catalog**.
3. Fill in:
   - `DATABASE_URL` — the Session pooler connection string (with your password in it)
   - `SUPABASE_URL` — the Project URL
   - `SUPABASE_SERVICE_KEY` — the secret key
   - `ADMIN_PASSWORD` — your admin password (min 10 characters)
   - `PUBLIC_WHATSAPP` — optional, e.g. `60123456789`; leave empty to hide
4. **Apply**. First build takes ~3–5 minutes. Your site address is shown at the top of the service page, e.g. `https://sublimatique.onrender.com`.
5. Admin: `https://<your-site>.onrender.com/admin` — username `admin`.

Every `git push` redeploys automatically; your data stays in Supabase.

## 3. Optional: demo jerseys or Telegram import

Run on your Mac with the same values (Render's shell is a paid feature):

```sh
cd ~/Downloads/SublimatiqueCatalog
DB_CLIENT=postgres DATABASE_URL='postgresql://…' \
STORAGE=supabase SUPABASE_URL=https://xxxx.supabase.co SUPABASE_SERVICE_KEY=sb_secret_… \
npm run db:seed:demo        # or: npm run import:telegram
```

## 4. Keep it awake (recommended, free)

1. Sign up at **https://cron-job.org** (free, no card).
2. **Create cronjob** → URL `https://<your-site>.onrender.com/api/health` → every **10 minutes** → Save.

This stops Render's free site from sleeping, and the health check touches Supabase daily so the project isn't paused.

## Troubleshooting

| Render log says | Fix |
| --- | --- |
| `password authentication failed` | Wrong password in `DATABASE_URL`, or the `[ ]` brackets were left in |
| `Timed out connecting` / `ENETUNREACH` | You used the Direct connection — use the **Session pooler** string |
| `Supabase Storage … 401/403` | `SUPABASE_SERVICE_KEY` must be the **secret / service_role** key, not the publishable/anon key |
| Password contains `@ : / # ?` | Reset the database password to letters and numbers only (Project Settings → Database) |
