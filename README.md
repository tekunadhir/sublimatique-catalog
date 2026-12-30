# Sublimatique catalog

A jersey catalog for a sublimation design studio: a public, image-first catalog with search, filters, design detail pages and quotation requests, and a secure admin dashboard for uploading and managing designs.

## Stack

- React 18 + Vite + Tailwind (frontend)
- Express 5 REST API
- Database: **SQLite** (default, built into Node, nothing to install), **PostgreSQL**/Supabase (`DB_CLIENT=postgres`, built-in client, no extra package), **Turso** (`DB_CLIENT=turso`) or **MySQL** (`DB_CLIENT=mysql`)
- Multer image uploads stored in `uploads/` or Supabase Storage (`STORAGE=supabase`); optional in-browser optimisation to 2400 px WebP
- JWT admin sessions in HttpOnly, SameSite=Strict cookies; bcrypt password hash

## Quick start (local)

Requires **Node.js 22.13+** (for the built-in SQLite driver).

```sh
npm install            # only if node_modules is missing
npm run setup          # creates .env: admin username + password, random JWT secret
npm run db:seed:demo   # optional: 6 sample jerseys with front/back mockups
npm run dev:all        # API on :3000 + website on :5173
```

- Public catalog: http://localhost:5173
- Admin dashboard: http://localhost:5173/admin

`npm run dev` (Vite only) and `npm run server` (API only) still work if you prefer two terminals.

## Database

Migrations run automatically when the API starts, and default categories and jersey types are seeded into empty tables.

| Command | What it does |
| --- | --- |
| `npm run db:migrate` | Apply pending migrations (`server/migrations.js`) |
| `npm run db:seed` | Add any missing default categories and jersey types |
| `npm run db:seed:demo` | Add demo designs (codes start with `DEMO-`; delete them in the admin) |

Tables: `categories`, `jersey_types`, `designs`, `design_images` (gallery with front/back/side/detail views and order), `design_colours`, `enquiries`, `schema_migrations`.

- **SQLite**: data lives in `data/sublimatique.db` (`SQLITE_FILE`). Back up this file and `uploads/` together.
- **MySQL**: create the database with `server/schema.sql`, then set `DB_CLIENT=mysql` and the `DB_*` variables in `.env`. The app user needs CREATE/ALTER rights so migrations can run. Existing databases made with the earlier schema are upgraded in place: existing single images are moved into the gallery table.

## Admin features

- Secure login (rate-limited, timing-safe, HttpOnly cookie, cross-origin mutation check)
- Upload designs with up to 12 images each (drag & drop), tag each as Front / Back / Side / Detail / Mockup, reorder, and set the cover
- Name, code, description, fabric, jersey type, category and colour variations
- Edit, delete (removes image files too), publish/unpublish and feature from the list
- Manage jersey types and categories (add, rename, delete when unused)
- Enquiries inbox with status (new / contacted / closed)

Uploads are validated by MIME type **and** file signature (JPG, PNG, WebP only, 50 MB max each by default; change `MAX_UPLOAD_MB` in `.env`).

## Public catalog

- Home: animated hero showcasing featured designs, jersey types, featured grid, collections, process, CTA
- `/designs`: type chips, collection filter, search (name, code, colour, description), sort. Filters live in the URL so they can be shared
- `/designs/:id`: gallery with front/back tabs, thumbnails, full-screen lightbox (keyboard arrows + Esc), colour variations, quotation drawer, optional WhatsApp link (`PUBLIC_WHATSAPP`)
- Data is loaded from the API and refreshed when the tab regains focus, so publish/unpublish shows up without a manual reload

## Publish online for free

- **No credit card:** **[deploy/DEPLOY-FREE.md](deploy/DEPLOY-FREE.md)** — Render (website) + Supabase (database and images), using `render.yaml`.
- **Own server:** **[deploy/DEPLOY.md](deploy/DEPLOY.md)** — Oracle Cloud Always Free VM + one setup script (needs a card for verification).

## Production

```sh
npm run build
NODE_ENV=production npm start   # serves dist/ and the API from one port
```

Set `CLIENT_ORIGIN` / `PUBLIC_BASE_URL` to your real origin, serve over HTTPS (cookies are `Secure` in production), and put `uploads/` (and `data/` for SQLite) on persistent storage with backups.
