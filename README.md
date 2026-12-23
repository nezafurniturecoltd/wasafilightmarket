# WasaFi Light Market (Node.js + HTML + CSS + JavaScript)

Plain Node.js/Express app that renders HTML pages on the server, styled by
`public/css/style.css`, with a little browser JavaScript in `public/js/app.js`.
It uses your existing MariaDB database `wasafi_light_market` (no schema rebuild).

## One-time setup (PowerShell)

```powershell
cd "G:\VENDOR PRO\wasafilightmarket-js"
npm install
Copy-Item .env.example .env        # or copy your existing .env.local here
notepad .env                        # set DB_PASSWORD and AUTH_SECRET
```

The app reads `.env.local` first and then `.env`, so your existing `.env.local`
(DB_*, AUTH_SECRET) works unchanged. `NEXT_PUBLIC_SITE_URL` is also understood.

## Marketplace operations

Client accounts can browse, buy, and publish products for commissioner deals.
Client listings and contact details are private to verified commissioners and
administrators (clients can see their own listing). Commissioners express
interest, the client chooses one and sends an offer, and acceptance locks the
listing until purchase or cancellation. On purchase, the product transfers to
that commissioner and becomes available in their company listings. The
commissioner can update the resale details except the product condition.
Verified commissioners can also publish their own listings, review purchase
inquiries, record sales and offline transactions, and update their public
profiles. Clients can browse commissioner profiles and leave dated ratings.

Product photos are resized and compressed to JPEG in the browser before upload.
The app stores uploads on the local filesystem by default; database records store
only their relative paths. For Wasmer, create a persistent volume mounted at
`/data` and set `WASAFI_STORAGE_ROOT=/data` in the app environment. If the
variable is missing, Linux deployments automatically use `/data` when that
directory exists; local development continues to use the project directory.
Both public media and private seller-verification photos persist under the
selected storage root.

On the first startup with a persistent root selected, the app copies existing
`media_uploads/` and `private_uploads/` directories into that root, preserving
their names and subdirectories so database paths remain valid. This one-time
migration only copies files that still exist in the old app filesystem; it
cannot recover files already removed by a deployment, so keep a backup.
Wasmer volume setup and access details:
https://docs.wasmer.io/edge/learn/volumes

Signed-in users receive unread notifications for new client products, commissioner
interest, client offers, deal decisions, completed purchases, listing
moderation, and purchase inquiries. Use the notification bell to review alerts
or clear the unread count. Administrators can also send custom notifications to
all active, verified commissioners or to one selected commissioner from the
administrator console. Active administrators are notified about new client
listings, commissioner applications, and marketplace reports.

For an existing database, select the marketplace database in your SQL client
and apply [`sql/002_company_marketplace.sql`](./sql/002_company_marketplace.sql)
and [`sql/003_expand_marketplace_categories.sql`](./sql/003_expand_marketplace_categories.sql)
and [`sql/004_client_product_deals.sql`](./sql/004_client_product_deals.sql)
and [`sql/005_notifications.sql`](./sql/005_notifications.sql) and
[`sql/006_expense_ideas_and_commission_fees.sql`](./sql/006_expense_ideas_and_commission_fees.sql)
before running the updated app. These migrations add expanded marketplace
categories, the client/commissioner deal workflow, notifications, and the
commissioner fee ledger and shared expense feedback without removing existing
listings. Migration 004 also moves currently live products owned by client
accounts into the private commissioner-deal queue; products already transferred
to a commissioner remain live.
Fresh databases created with `npm run setup-db` include these tables and
categories already. `npm run setup-db` drops and recreates the configured
database, so it now refuses to run unless you explicitly confirm the reset for
that command. Never use it on a database with data you need to keep.

The phone listing feature loads [`data/tac_full.csv`](./data/tac_full.csv) into
a server-side in-memory index at startup; it does not require the TAC catalog
to be imported into MySQL. Six- and seven-digit numeric TACs are padded to
eight digits, malformed rows are skipped, and duplicate TACs use the last row.
The entered full IMEI is checked but is not stored with the product.

Laptop listings search the combined [`data/laptops_cleaned.csv`](./data/laptops_cleaned.csv)
and [`data/laptops.csv`](./data/laptops.csv) catalogs. Selecting a model fills
the product title and saves all available non-price source specifications in
the listing description. Catalog prices are never used; the listing price is
entered manually, and the laptop catalogs are not stored in MySQL.

Administrators can create verified commissioner accounts with an initial password.
Administrators record business expenses; commissioners can comment on those
expenses and share separate expense ideas with the admin/commissioner team.
Each recorded RWF commissioner sale creates a separate company fee: 500 for
sales up to 10,000 RWF, 1,000 up to 100,000, 2,000 up to 500,000, 5,000 up to
1,000,000, 15,000 up to 10,000,000, and 30,000 above that. Commissioners submit
a payment reference for administrator approval. Approved fees count as company
fee income in the admin income report and Excel export. Purchase costs count
only when linked to a sale; unsold inventory is excluded from cost of goods sold.

Add the profile-picture column once (phpMyAdmin > wasafi_light_market > SQL):

```sql
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_path VARCHAR(500) NULL AFTER phone_public;
```

## Run

```powershell
npm start           # or: npm run dev  (auto-restarts on changes)
```

## Fresh database setup

Configure `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD`, then run:

```powershell
$env:ALLOW_DATABASE_RESET = "YES"
try { npm run setup-db } finally { Remove-Item Env:ALLOW_DATABASE_RESET }
```

This recreates the configured database, creates all tables and stored procedures,
and seeds the marketplace categories. It requires a database account with
`CREATE`, `DROP`, `ALTER`, `REFERENCES`, and procedure creation privileges.

Open http://localhost:3000 — health check: http://localhost:3000/health

Create the first admin (only works while no admin exists): `npm run create-admin`

## Folders

- `server.js` – app entry
- `src/routes/` – public pages, auth (incl. Google), dashboard, admin, report
- `src/html.js` – safe HTML templating (auto-escapes everything)
- `public/` – CSS, browser JS, images
- `media_uploads/` – local product photos + avatars (served through checked `/media/...`)
- `private_uploads/` – local seller verification photos (admin/applicant only)
- `WASAFI_STORAGE_ROOT` – optional persistent upload root (for example `/data` on Wasmer)

## Google sign-in setup

Google sign-in is implemented using OpenID Connect. You must create OAuth
credentials in your own Google Cloud project; never commit or share the client
secret.

### 1. Create a Google OAuth client

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select or
   create a project.
2. Configure the OAuth consent screen / Google Auth Platform branding. For a
   personal marketplace, choose **External** audience. While the app is in
   **Testing**, add the Google accounts that should be allowed to sign in as
   test users.
3. Create an OAuth client with application type **Web application**.
4. Add this exact **Authorized redirect URI**:

   ```text
   http://localhost:3000/auth/callback
   ```

   This app uses a server-side callback, so an authorized JavaScript origin is
   not required for local development.
5. Copy the generated client ID and client secret.

Google may update its console navigation; the key requirements are a Web
application OAuth client, External/test-user access for development, and an
exact redirect URI match.

### 2. Add credentials locally

Open `.env.local` in the project root (or `.env` if you do not use `.env.local`)
and add:

```dotenv
SITE_URL=http://localhost:3000
GOOGLE_CLIENT_ID=paste-your-client-id-here
GOOGLE_CLIENT_SECRET=paste-your-client-secret-here
```

Keep the secret private and leave these values out of source control. `.env*`
files are ignored by Git.

### 3. Restart and test

Restart the server after changing environment variables:

```powershell
npm run dev
```

Open `http://localhost:3000/login` and choose **Continue with Google**. The
Google account must be added as a test user while the OAuth consent screen is
in Testing. The app requests only `openid`, `email`, and `profile`; Google
accounts are created as buyer accounts. If the email already belongs to an
active marketplace account, Google sign-in uses that account.

### Production

Use your real HTTPS domain, for example `https://market.example.com`, as
`SITE_URL`, and add this exact URI to the OAuth client:

```text
https://market.example.com/auth/callback
```

Keep the production client secret in the hosting provider's secret/environment
configuration, not in Git. Google OAuth cannot be fully tested until valid
credentials are configured.
