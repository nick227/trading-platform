import { test, expect } from '@playwright/test'

const strategies = [
  {templateId:'historical-sample',name:'Historical Strategy',defaults:{tickers:['SPY'],maxOrderNotional:1000,allocatedAmount:5000},description:'The strategy compares published price signals against configured trading rules.',windows:{
    '5Y':{status:'ok',symbolsTested:3,symbolsTraded:2,medianReturnPct:-7.25,medianBuyAndHoldPct:3.5,trades:6},
    '1Y':{status:'ok',symbolsTested:3,symbolsTraded:0,medianReturnPct:0,medianBuyAndHoldPct:1.4,trades:0},
  }},
  {templateId:'tmpl_ai_catalyst_momentum',name:'AI Momentum & Technical Breakout',tags:['ai'],description:'This strategy uses AI-assisted analysis to evaluate potential trades.',windows:{forward:{status:'awaiting_sessions'}}},
  {templateId:'unavailable-sample',name:'Historical Data Unavailable',windows:{'5Y':{status:'not_backtestable'}}},
]
// The legacy catalog URL now redirects to Community. Exercise the shipped route,
// including its independent directory endpoints, instead of the retired card layout.
async function mockCatalog(page, status = 200) {
  await page.route('**/api/public/platform-bots*', route => route.fulfill({ json: { bots: [] } }))
  await page.route('**/api/public/profiles*', route => route.fulfill({
    status, json: status === 200 ? { profiles: [] } : { error: 'unavailable' },
  }))
  await page.route('**/api/public/buy-lists*', route => route.fulfill({
    json: { buyLists: [] },
  }))
  await page.route('**/api/public/strategies', route => route.fulfill({
    status, json: status === 200 ? { data: strategies } : { error: 'unavailable' },
  }))
}
const historical = page => page.getByTestId('community-catalog-row').filter({ has: page.getByRole('link', { name: 'Historical Strategy', exact: true }) })

for (const width of [320, 375, 768, 1024, 1440]) {
  test(`legacy catalog opens readable Community evidence at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await mockCatalog(page)
    await page.goto('/strategies')
    await page.getByRole('tab', { name: 'Strategies', exact: true }).click()
    await expect(page).toHaveURL(/\/profiles$/)
    await expect(page.getByRole('heading', { name: 'Community', level: 1 })).toBeVisible()
    await expect(page.getByTestId('community-catalog-row')).toHaveCount(4)
    await expect(historical(page)).toContainText('$1,000')
    await expect(historical(page).getByRole('link', { name: 'Historical Strategy', exact: true })).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
  })
}

test('catalog names provide keyboard-accessible strategy navigation', async ({ page }) => {
  await mockCatalog(page)
  await page.goto('/strategies')
  await page.getByRole('tab', { name: 'Strategies', exact: true }).click()
  const link = historical(page).getByRole('link', { name: 'Historical Strategy', exact: true })
  await link.focus()
  await expect(link).toBeFocused()
  await expect(link).toHaveAttribute('href', '/strategies/historical-sample')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/strategies\/historical-sample$/)
})

test('catalog failure displays an understandable error without invented evidence', async ({ page }) => {
  await mockCatalog(page, 503)
  await page.goto('/strategies')
  await page.getByRole('tab', { name: 'Strategies', exact: true }).click()
  await expect(page.getByText('Directory unavailable', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible()
  await expect(page.getByTestId('community-catalog-row')).toHaveCount(0)
})

test('search and category filters preserve the configured amount', async ({ page }) => {
  await mockCatalog(page)
  await page.goto('/strategies')
  await page.getByRole('tab', { name: 'Strategies', exact: true }).click()
  await expect(page.getByTestId('community-catalog-row')).toHaveCount(4)
  await page.getByRole('tab', { name: 'Strategies', exact: true }).click()
  await expect(page.getByTestId('community-catalog-row')).toHaveCount(4)
  await page.getByRole('searchbox', { name: 'Search strategies or symbols' }).fill('Historical Strategy')
  await expect(page.getByTestId('community-catalog-row')).toHaveCount(1)
  await expect(historical(page)).toContainText('$1,000')
})

test('catalog rows navigate to the selected strategy', async ({ page }) => {
  await mockCatalog(page)
  await page.goto('/strategies')
  await page.getByRole('tab', { name: 'Strategies', exact: true }).click()
  await historical(page).locator('td').nth(1).click()
  await expect(page).toHaveURL(/\/strategies\/historical-sample$/)
})

test('missing public simulation activity is not represented as zero fills', async ({ page }) => {
  await mockCatalog(page)
  await page.goto('/strategies')
  await page.getByRole('tab', { name: 'Strategies', exact: true }).click()
  for (const name of ['Historical Strategy', 'Historical Data Unavailable']) {
    const row = page.getByTestId('community-catalog-row').filter({ has: page.getByRole('link', { name, exact: true }) })
    await expect(row.locator('td').nth(4)).toContainText('—')
    await expect(row.locator('td').nth(4)).toContainText('No public sim')
  }
})
