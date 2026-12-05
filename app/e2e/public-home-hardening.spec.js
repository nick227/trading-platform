import { test, expect } from '@playwright/test'

test('public homepage survives all public endpoint failures without blocking registration', async ({ page }) => {
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))

  await page.route('**/api/public/**', (route) =>
    route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable' }) })
  )
  await page.route('**/api/alpha-engine/public/accuracy', (route) =>
    route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable' }) })
  )

  await page.goto('/')
  const home = page.getByTestId('public-home')
  await expect(home.getByRole('heading', { name: 'Automated stock trading and market research, built in the open.' })).toBeVisible()
  await expect(home.getByTestId('stat-active-programs')).toHaveText('—')
  await expect(home.getByTestId('stat-recorded-fills')).toHaveText('—')
  await expect(home.getByTestId('stat-public-profiles')).toHaveText('—')
  await expect(home.getByTestId('stat-weekly-coverage')).toHaveText('—')

  await expect(home.getByTestId('intelligence-dashboard')).toContainText('Platform activity is temporarily unavailable.')
  await expect(home.locator('#ai-personalities')).toContainText('Public personality profiles are temporarily unavailable.')

  await home.getByTestId('network-node-paper-portfolios').click()
  await expect(home.getByTestId('network-inspector')).toContainText('Paper Portfolios')
  await home.getByRole('tab', { name: 'Rejected Ideas' }).click()
  await expect(home.getByTestId('lab-exp-003')).toContainText('Wikipedia attention')

  await expect(home.getByTestId('home-hero-actions').getByRole('link', { name: 'Create Free Account' })).toBeVisible()
  await expect(home.getByTestId('home-hero-actions').getByRole('link', { name: 'Login' })).toBeVisible()
  expect(errors).toEqual([])
})

for (const width of [320, 375, 768, 1440]) {
  test(`degraded public homepage remains within viewport at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.route('**/api/public/platform-bots', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { bots: [] } }) })
    )
    await page.route('**/api/public/profiles/feed', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { items: [] } }) })
    )
    await page.route('**/api/public/profiles', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { profiles: [] } }) })
    )
    await page.route('**/api/public/strategies', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) })
    )
    await page.route('**/api/public/buy-lists', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { buyLists: [] } }) })
    )
    await page.route('**/api/alpha-engine/public/accuracy', (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable' }) })
    )

    await page.goto('/')
    await page.locator('#free-beta').scrollIntoViewIfNeeded()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /TradeLoom brings automated stock bots/)
  })
}
