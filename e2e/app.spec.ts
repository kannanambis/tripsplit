import { expect, test, type Page } from '@playwright/test'

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.evaluate(() => localStorage.clear()); await page.goto('/') })
const openTrip = async (page: Page) => { await page.getByRole('link', { name: /Tokyo & Kyoto/ }).click(); await expect(page.getByRole('heading', { name: 'Tokyo & Kyoto 2026' })).toBeVisible() }

test('demo mode: banner, seeded trip, balances add up', async ({ page }) => {
  await expect(page.getByText('Local Demo Mode')).toBeVisible()
  await openTrip(page)
  await expect(page.getByText('$1,180.00')).toBeVisible()
  await page.getByRole('tab', { name: 'Balances' }).click()
  await expect(page.getByText('3 vs 6 payments')).toBeVisible()
  await expect(page.getByText('gets back $649.57')).toBeVisible()
  await page.getByRole('button', { name: 'Per currency' }).click()
  await expect(page.getByRole('combobox', { name: 'Currency' })).toBeVisible()
})

test('add an equal-split expense and see balances change', async ({ page }) => {
  await openTrip(page)
  await page.getByRole('button', { name: 'Add expense' }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByPlaceholder('Dinner at Ichiran').fill('Taxi')
  await dlg.getByPlaceholder('0.00').fill('40')
  await dlg.getByRole('button', { name: 'Save expense' }).click()
  await expect(page.getByText('Taxi')).toBeVisible()
  await page.getByRole('tab', { name: 'Balances' }).click()
  // Alice was +649.57; she paid 40 and owes 10 of it => +30 => 679.57
  await expect(page.getByText('gets back $679.57')).toBeVisible()
  await page.getByRole('tab', { name: 'Activity' }).click()
  await expect(page.getByText('added "Taxi"')).toBeVisible()
})

test('validation: exact split that does not add up is rejected, nothing saved', async ({ page }) => {
  await openTrip(page)
  await page.getByRole('button', { name: 'Add expense' }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByPlaceholder('Dinner at Ichiran').fill('Bad split')
  await dlg.getByPlaceholder('0.00').fill('100')
  await dlg.getByRole('tab', { name: 'Exact' }).click()
  await dlg.getByLabel('Alice owes').fill('60')
  await dlg.getByLabel('Bob owes').fill('30')
  await expect(dlg.getByText(/left to allocate/)).toBeVisible()
  await dlg.getByRole('button', { name: 'Save expense' }).click()
  await expect(dlg.getByRole('alert')).toContainText('off by')
})

test('settling up records a payment and shrinks the plan', async ({ page }) => {
  await openTrip(page)
  await page.getByRole('tab', { name: 'Balances' }).click()
  await page.getByRole('button', { name: 'Settle' }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Save payment' }).click()
  await expect(page.getByText('Payments recorded')).toBeVisible()
  await expect(page.getByText('None yet.')).toBeHidden()
  await expect(page.getByText('2 vs')).toBeVisible()
})

test('search and filters narrow the ledger; CSV export downloads', async ({ page }) => {
  await openTrip(page)
  await page.getByLabel('Search expenses').fill('ramen')
  await expect(page.getByText('Ramen dinner')).toBeVisible()
  await expect(page.getByText('Shinkansen to Kyoto')).toBeHidden()
  await page.getByLabel('Search expenses').fill('')
  const dl = page.waitForEvent('download')
  await page.getByRole('button', { name: 'CSV' }).click()
  expect((await dl).suggestedFilename()).toBe('Tokyo & Kyoto 2026.csv')
})

test('insights charts load lazily', async ({ page }) => {
  await openTrip(page)
  await page.getByRole('tab', { name: 'Insights' }).click()
  await expect(page.getByText('Total trip spend')).toBeVisible()
  await expect(page.getByText('$2,121.70')).toBeVisible()
  await expect(page.locator('svg.recharts-surface').first()).toBeVisible()
})

const joinForm = async (page: Page, name: string, email: string) => {
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Your email').fill(email)
  await page.getByRole('button', { name: 'Continue' }).click()
}

test('friend joins with name + email (no verification) and claims the placeholder', async ({ page }) => {
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.goto('/#/invite/demo-invite-tokyo')
  await joinForm(page, 'Dev', 'dev@example.com')
  await page.getByRole('button', { name: /I'm Dev/ }).click()
  await expect(page.getByRole('heading', { name: 'Tokyo & Kyoto 2026' })).toBeVisible()
  await expect(page.getByText('$1,180.00')).toBeVisible()          // can see the trip's expenses straight away
  await page.getByRole('tab', { name: 'People' }).click()
  await expect(page.getByText('(you)')).toBeVisible()
})

test('join form validates, and a returning friend with the same email gets the same seat', async ({ page }) => {
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.goto('/#/invite/demo-invite-tokyo')
  await joinForm(page, 'Gowdam', 'not-an-email')
  await expect(page.getByRole('alert')).toContainText('valid email')
  await joinForm(page, 'Gowdam', 'Gowdam@Example.com')
  await page.getByRole('button', { name: /^Join as Gowdam/ }).click()
  await expect(page.getByRole('heading', { name: 'Tokyo & Kyoto 2026' })).toBeVisible()

  let message = ''                                                  // guest sign-out is warned, and tells them how to get back
  page.once('dialog', (d) => { message = d.message(); void d.accept() })
  await page.getByRole('button', { name: 'Sign out' }).first().click()
  expect(message).toContain('invite link')

  await page.goto('/#/invite/demo-invite-tokyo')                    // "new phone": fresh session, same email
  await joinForm(page, 'Gowdam again', 'gowdam@example.com')
  await page.getByRole('button', { name: /^Join as/ }).click()
  await page.getByRole('tab', { name: 'People' }).click()
  await expect(page.locator('main li').filter({ hasText: 'Gowdam' })).toHaveCount(1)   // still one Gowdam seat, not two
  await expect(page.locator('main li').filter({ hasText: 'Gowdam' })).toContainText('(you)') // and it's the new session's
  await expect(page.locator('main').getByText('Gowdam again')).toHaveCount(0)
})

test('dark mode toggles and persists', async ({ page }) => {
  await page.getByRole('button', { name: 'Toggle dark mode' }).first().click()
  const dark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
  await page.reload()
  expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(dark)
})

test('mobile viewport: bottom nav, no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 })
  await openTrip(page)
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('admin: removing someone who is in expenses is refused; release lets a member re-join', async ({ page }) => {
  await openTrip(page)
  await page.getByRole('tab', { name: 'People' }).click()
  await page.getByRole('button', { name: 'Remove Dev (not joined yet)' }).click() // confirm dialog auto-dismissed -> nothing happens
  page.once('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Remove Dev (not joined yet)' }).click()
  await expect(page.getByRole('alert')).toContainText('appears in expenses')
  page.once('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Let them re-join' }).first().click()
  await expect(page.getByText('placeholder')).toHaveCount(2) // Dev + the member just released
  await page.getByRole('tab', { name: 'Activity' }).click()
  await expect(page.getByText(/was reset so they can re-join/)).toBeVisible()
})
