# Architecture
React 19 + Vite + TS + Tailwind 4 → static `dist/` on GitHub Pages (HashRouter, `base: './'`).
`src/lib/db/` repository interface with two implementations chosen at build time: **local** (localStorage, seeded demo) and **supabase** (Postgres + RLS + Realtime + Storage).
Pure logic in `src/lib/{money,split,debts,receipt}.ts` (unit-tested). Schema + RLS + RPCs: `supabase/migrations/20261218000000_initial_schema.sql`.
Rates: Frankfurter v2 → IndexedDB cache (12h) → stale cache → built-in fallback table.
Offline: Workbox precache of the app shell; failed expense/settlement writes queue in IndexedDB and replay on `online`.
