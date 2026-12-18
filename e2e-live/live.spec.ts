import { expect, test } from '@playwright/test'

// Manual check against the DEPLOYED site. Needs LIVE_SUPABASE_URL + LIVE_ANON_KEY (the public values).
// Organiser sign-in needs a real email link, so this covers the other half: what a stranger can and cannot do.
const url = process.env.LIVE_SUPABASE_URL!, anon = process.env.LIVE_ANON_KEY!

test('live: the sign-in page offers no way in for strangers, and a stranger\'s session gets nothing', async ({ page, request }) => {
  await page.goto('./')
  await expect(page.getByText('Local Demo Mode')).toHaveCount(0)                    // real Supabase
  await expect(page.getByRole('heading', { name: 'Organiser sign-in' })).toBeVisible()
  await expect(page.getByText(/Open the invite link/i)).toBeVisible()
  await expect(page.getByRole('button', { name: /google/i })).toHaveCount(0)

  // A stranger can still mint an anonymous session through the public API; it must be worthless.
  const su = await request.post(`${url}/auth/v1/signup`, { headers: { apikey: anon }, data: { data: { name: 'Stranger' } } })
  const jwt = (await su.json()).access_token as string
  expect(jwt).toBeTruthy()
  const h = { apikey: anon, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' }
  const create = await request.post(`${url}/rest/v1/trips`, { headers: h, data: { title: 'hack', start_date: '2026-01-01', end_date: '2026-01-02' } })
  expect(create.status()).toBeGreaterThanOrEqual(400)
  expect(await (await request.get(`${url}/rest/v1/trips?select=id`, { headers: h })).json()).toEqual([])
  expect(await (await request.get(`${url}/rest/v1/trip_members?select=id`, { headers: h })).json()).toEqual([])
  expect((await request.get(`${url}/rest/v1/trip_creators?select=email`, { headers: h })).status()).toBeGreaterThanOrEqual(400)
  expect((await (await request.post(`${url}/rest/v1/rpc/can_create_trips`, { headers: h, data: {} })).json())).toBe(false)
  expect((await request.post(`${url}/rest/v1/rpc/accept_trip_invite`, { headers: h, data: { invite_token: 'guess' } })).status()).toBeGreaterThanOrEqual(400)
})
