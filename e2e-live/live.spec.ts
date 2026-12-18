import { expect, test } from '@playwright/test'

// Manual check against the DEPLOYED site. A signed-in organiser needs a real email link, so this
// covers the other half of the access model: what a stranger / guest can and cannot do.
test('live: a guest cannot create trips or see anyone else\'s trip', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage()
  let anon = '', token = ''
  page.on('request', (r) => { const k = r.headers()['apikey']; if (k) anon = k; const a = r.headers()['authorization']; if (a?.startsWith('Bearer ey') && a.length > 400) token = a.slice(7) })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))

  await page.goto('./')
  await expect(page.getByText('Local Demo Mode')).toHaveCount(0)        // running on real Supabase
  await page.getByLabel('Guest name').fill('Stranger')
  await page.getByRole('button', { name: 'Join', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'My trips' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'New trip' })).toHaveCount(0)
  await expect(page.getByText(/invite link/)).toBeVisible()

  // Bypass the UI: try the API directly with the guest's own valid session.
  const api = await page.evaluate(async ([anonKey, jwt]) => {
    const k = Object.keys(localStorage).find((x) => x.endsWith('-auth-token'))!
    const url = `https://${k.replace('sb-', '').replace('-auth-token', '')}.supabase.co`
    const h = { apikey: anonKey, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' }
    const create = await fetch(`${url}/rest/v1/trips`, { method: 'POST', headers: h, body: JSON.stringify({ title: 'hack', start_date: '2026-01-01', end_date: '2026-01-02', base_currency: 'USD' }) })
    const read = await (await fetch(`${url}/rest/v1/trips?select=id`, { headers: h })).json()
    const allow = await fetch(`${url}/rest/v1/trip_creators?select=email`, { headers: h })
    return { create: create.status, trips: read.length, allowlist: allow.status }
  }, [anon, token])
  expect(api.create).toBeGreaterThanOrEqual(400)   // blocked by RLS
  expect(api.trips).toBe(0)
  expect(api.allowlist).toBeGreaterThanOrEqual(400) // allowlist is invisible to clients
  expect(errors).toEqual([])
})
