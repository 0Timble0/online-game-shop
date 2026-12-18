# GREENPIXEL game store

## Run locally
1. Install Node.js 18 or newer.
2. In this folder run `npm install`.
3. Run `npm start`.
4. Open http://localhost:3000.

The server creates `data/greenpixel.sqlite` automatically and seeds the sample games and admin user on first start.

## Admin account
- Email: `admin@admingp`
- Initial password: `123`

This initial password is intentionally the value requested. Change it before exposing the site to the internet. Set `ADMIN_PASSWORD` before the first server start to choose a different initial password. Existing admin accounts are not overwritten.

## How accounts and purchases work
- Registration and sign-in go to the Express backend.
- Passwords are hashed with bcrypt; plaintext passwords are not stored.
- Login state uses an HTTP-only session cookie. The session store is SQLite.
- A successful checkout inserts a purchase row containing user, game, amount and timestamp. It also increments the game's sales count.
- The admin-only purchase-history endpoint returns all purchase records. Only accounts with the `admin` role can access it.
- The current checkout is a demo: no payment provider is connected and no real money is charged. A production store must verify payment with a payment processor before recording a paid order.
- The black/white theme preference is saved in browser localStorage.

## Project layout
- `index.html` — page markup
- `css/styles.css` — styles
- `js/app.js` — browser logic
- `img/minecraft.png` — placeholder game image; replace with your real artwork
- `server.js` — backend/API
- `data/` — SQLite database and session database, created at runtime

Before production deployment, set a long random `SESSION_SECRET`, use HTTPS, change the admin password, add rate limiting/CSRF protection, and configure backups.


### Game cover images
Admins can upload JPG, PNG, WEBP, or GIF covers (up to 5 MB) when adding a game or editing an existing game's price. Uploaded files are stored in `img/` and their paths are saved with each game. Run `npm install` after updating dependencies.

## Keep uploads and database data on Render across deploys

Render's normal service filesystem is ephemeral. To keep uploaded game covers,
SQLite users, purchases, games, and sessions across deploys, attach a **persistent
disk** to the web service (persistent disks require a paid Render service).

1. In Render, open the web service and add a persistent disk.
2. Set its mount path to `/var/data`.
3. In the service's Environment settings, add:
   - `DATA_DIR=/var/data`
   - `IMAGE_DIR=/var/data/img`
4. Redeploy the service.

The server creates `/var/data/img` automatically and serves those files at `/img/...`.
The SQLite database and session database are stored under `/var/data` as well.

**Important:** Adding a disk does not automatically copy files from the old ephemeral
filesystem. Back up/download any existing `data/` and uploaded `img/` files before
switching if you need to preserve the current accounts, purchases, game settings,
and covers. Keep regular backups of the persistent disk; it is persistent storage,
not a substitute for backups. On Render's free plan, use external managed storage
(e.g. a hosted database plus object storage) instead of relying on the local filesystem.
