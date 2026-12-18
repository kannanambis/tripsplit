import { expect, test, type Page } from '@playwright/test'

const guest = async (page: Page, name: string) => {
  await page.getByLabel('Guest name').fill(name)
  await page.getByRole('button', { name: 'Join', exact: true }).click()
}

test('live: host + friend share a trip through the invite link, with realtime', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage()
  const friend = await (await browser.newContext()).newPage()
  const errors: string[] = []
  let anon = ''
  host.on('request', (r) => { const k = r.headers()['apikey']; if (k) anon = k }) // the app's own public key, needed to call REST for cleanup
  for (const p of [host, friend]) p.on('pageerror', (e) => errors.push(e.message))

  // ── host: guest sign-in, create trip, add placeholder + expense
  await host.goto('./')
  await expect(host.getByText('Local Demo Mode')).toHaveCount(0) // really running on Supabase
  await guest(host, 'Host')
  await host.getByRole('button', { name: 'New trip' }).click()
  await host.getByLabel('Trip name').fill('Live smoke test')
  await host.getByRole('button', { name: 'Create trip' }).click()
  await expect(host.getByRole('heading', { name: 'Live smoke test' })).toBeVisible()
  const tripId = host.url().split('/trip/')[1]
  await host.getByRole('tab', { name: 'People' }).click()
  await host.getByLabel('Placeholder name').fill('Dev')
  await host.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(host.getByText('Dev').first()).toBeVisible()
  const invite = await host.getByLabel('Invite link').inputValue()
  expect(invite).toContain('#/invite/')

  await host.getByRole('tab', { name: 'Expenses' }).click()
  await host.getByRole('button', { name: 'Add expense' }).click()
  const dlg = host.getByRole('dialog')
  await dlg.getByPlaceholder('Dinner at Ichiran').fill('Dinner')
  await dlg.getByPlaceholder('0.00').fill('90')
  await dlg.getByRole('button', { name: 'Save expense' }).click()
  await expect(host.getByText('Dinner')).toBeVisible()

  // ── friend: opens the invite, signs in as guest, claims the placeholder
  await friend.goto(invite)
  await guest(friend, 'Friend')
  await friend.getByRole('button', { name: /I'm Dev/ }).click()
  await expect(friend.getByRole('heading', { name: 'Live smoke test' })).toBeVisible()
  await expect(friend.getByText('Dinner')).toBeVisible()                 // history already theirs
  await friend.getByRole('tab', { name: 'Balances' }).click()
  await expect(friend.getByText(/owes \$45\.00/).first()).toBeVisible()  // 90 split between Host and Dev

  // ── realtime: friend adds an expense, host sees it without reloading
  await friend.getByRole('tab', { name: 'Expenses' }).click()
  await friend.getByRole('button', { name: 'Add expense' }).click()
  const d2 = friend.getByRole('dialog')
  await d2.getByPlaceholder('Dinner at Ichiran').fill('Taxi')
  await d2.getByPlaceholder('0.00').fill('20')
  await d2.getByRole('button', { name: 'Save expense' }).click()
  await expect(host.getByText('Taxi')).toBeVisible({ timeout: 15_000 })

  // ── security: a third, unrelated guest cannot open the trip
  const outsider = await (await browser.newContext()).newPage()
  await outsider.goto('./'); await guest(outsider, 'Outsider')
  await outsider.goto(`./#/trip/${tripId}`)
  await expect(outsider.getByText(/not a member|Cannot|no rows|JSON object/i)).toBeVisible()

  // ── cleanup: host deletes the trip (admin-only under RLS)
  const del = await host.evaluate(async ([id, anon]) => {
    const k = Object.keys(localStorage).find((x) => x.endsWith('-auth-token'))!
    const tok = JSON.parse(localStorage.getItem(k)!).access_token as string
    const base = k.replace('sb-', '').replace('-auth-token', '')
    const url = `https://${base}.supabase.co`
    const r = await fetch(`${url}/rest/v1/trips?id=eq.${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${tok}`, apikey: anon } })
    return r.status
  }, [tripId, anon])
  console.log('cleanup status', del)
  expect(del).toBeLessThan(300)
  expect(errors).toEqual([])
})
