import { defineConfig } from '@playwright/test'
// Manual smoke test against the DEPLOYED site + real Supabase. Not part of CI (creates real rows, then deletes the trip).
export default defineConfig({ testDir: 'e2e-live', timeout: 120_000, use: { baseURL: process.env.LIVE_URL ?? 'https://kannanambis.github.io/tripsplit/', trace: 'retain-on-failure' } })
