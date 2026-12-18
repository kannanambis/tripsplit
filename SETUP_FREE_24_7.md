# Put TripSplit live for $0 (about 5 minutes)

No credit card is needed for GitHub, GitHub Pages or Supabase's free tier.
Until you do this, the app still works in **Local Demo Mode** (data stays in your own browser only).

## 1. Supabase — create the database (click 1)
1. Sign in at <https://supabase.com> → **New project** (free plan). Wait ~2 min.
2. **SQL Editor → New query** → paste all of `supabase/migrations/20261218000000_initial_schema.sql` → **Run**.
3. **Project Settings → API**: copy the **Project URL** and the **anon public key** (you need both in step 3).

## 2. Supabase — turn on sign-in (click 2)
**Authentication → Sign In / Providers**
- **Anonymous sign-ins: ON** (this powers *Quick Guest Join*).
- **Email: ON.** The free plan can't customise email templates, so sign-in is by emailed **link** (open it in the same browser you requested it from). Custom SMTP would unlock a 6-digit code.
- **Google (optional):** needs a free OAuth client from Google Cloud Console. Paste its client ID/secret here and add the callback URL Supabase shows. Skip it and email + guest still work.

**Authentication → URL Configuration**
- **Site URL** and **Redirect URLs**: your Pages address, e.g. `https://<your-user>.github.io/<repo>/` (add `http://localhost:5173/` for local dev).

**Who can create trips (important).** Only emails on an allowlist can create trips; everyone else (including guests) can only *join by invite*. After running both migration files, add yourself once in the SQL Editor — keep your email out of the repo:
```sql
insert into public.trip_creators (email) values ('you@example.com');
```
Then sign in on the site with that email (emailed link) and you'll see **New trip**. The `supabase/migrations/` files run in name order.

## 3. GitHub — add the two secrets (click 3)
Repo → **Settings → Secrets and variables → Actions → New repository secret**
| Name | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | Project URL |
| `VITE_SUPABASE_ANON_KEY` | anon public key |

(The anon key is designed to be public; Row Level Security is what protects the data. Never use the `service_role` key.)

## 4. GitHub — switch on Pages (click 4)
Repo → **Settings → Pages → Build and deployment → Source: GitHub Actions**. Then push to `main`.
`deploy.yml` tests, builds and publishes automatically. `keep-supabase-alive.yml` pings the database every 4 days so the free project never pauses.

## Good to know
- **Free GitHub accounts need a public repo for Pages.** Your code is public; your data is not (it's behind Supabase RLS).
- GitHub switches off scheduled workflows after **60 days with no repo activity**. If that happens, open **Actions → Keep Supabase alive → Enable workflow**.
- Supabase's built-in email sender is rate-limited (a few emails per hour). Fine for a trip group; use Google or guest sign-in for bursts.
- Receipt OCR runs in the browser. The first scan downloads a ~10 MB language file once, then it's cached.
- Free tier limits: 500 MB database, 1 GB storage, 50k monthly active users. A friend group will never get near them.

## Run locally
```
npm install
cp .env.example .env     # leave blank for demo mode, or fill both values
npm run dev
npm test && npm run build
```

## Before you rely on it
- **No automatic backups on the free Supabase plan.** After each trip, open **Expenses → CSV** (and **PDF report**) and keep a copy.
- Friends' sessions live in their browser; iPhones can clear them after ~7 days of non-use. They just reopen the invite link and enter the same email to get back into the same seat.
- Invite links expire after 90 days.
- Guests can sign in without email, so anyone with the invite link can join that trip — share it only with people you trust, and use **Remove** / **Let them re-join** on the People tab if needed.

## Tests
- `npm test` — 55 tests: money/split/debt logic, receipt parser, and the **database schema + RLS policies run on an in-memory Postgres** (outsiders can't read or write, no privilege escalation, placeholder claim works).
- `npm run test:e2e` — 11 browser tests against the production build.
- `npm run test:live` — manual check of the *deployed* site (guest can't create trips or read others').
