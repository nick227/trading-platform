import { test, expect } from '@playwright/test'

const strategies = [
  {templateId:'historical-sample',name:'Historical Strategy',description:'The strategy compares published price signals against configured trading rules.',windows:{
    '5Y':{status:'ok',symbolsTested:3,symbolsTraded:2,medianReturnPct:-7.25,medianBuyAndHoldPct:3.5,trades:6},
    '1Y':{status:'ok',symbolsTested:3,symbolsTraded:0,medianReturnPct:0,medianBuyAndHoldPct:1.4,trades:0},
  }},
  {templateId:'tmpl_ai_catalyst_momentum',name:'AI Momentum & Technical Breakout',tags:['ai'],description:'This strategy uses AI-assisted analysis to evaluate potential trades.',windows:{forward:{status:'awaiting_sessions'}}},
  {templateId:'unavailable-sample',name:'Historical Data Unavailable',windows:{'5Y':{status:'not_backtestable'}}},
]
// The legacy catalog URL now redirects to Community. Exercise the shipped route,
// including its independent directory endpoints, instead of the retired card layout.
async function mockCatalog(page, status = 200) {
  await page.route('**/api/public/profiles*', route => route.fulfill({
    json: { profiles: [] },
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
    await expect(page).toHaveURL(/\/profiles$/)
    await expect(page.getByRole('heading', { name: 'Community', level: 1 })).toBeVisible()
    await expect(page.getByTestId('community-catalog-row')).toHaveCount(4)
    await expect(historical(page)).toContainText('−7.25%')
    await expect(historical(page).getByRole('link', { name: 'Historical Strategy', exact: true })).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
  })
}

test('catalog names provide keyboard-accessible strategy navigation', async ({ page }) => {
  await mockCatalog(page)
  await page.goto('/strategies')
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
  await expect(page.getByRole('alert')).toHaveText('Community could not be loaded.')
  await expect(page.getByTestId('community-catalog-row')).toHaveCount(0)
})

test('search and category filters preserve the published return', async ({ page }) => {
  await mockCatalog(page)
  await page.goto('/strategies')
  await expect(page.getByTestId('community-catalog-row')).toHaveCount(4)
  await page.getByRole('tab', { name: 'Rules', exact: true }).click()
  await expect(page.getByTestId('community-catalog-row')).toHaveCount(2)
  await page.getByRole('searchbox', { name: 'Search Community' }).fill('Historical Strategy')
  await expect(page.getByTestId('community-catalog-row')).toHaveCount(1)
  await expect(historical(page)).toContainText('−7.25%')
})

test('catalog descriptions are readable content rather than navigation targets', async ({ page }) => {
  await mockCatalog(page)
  await page.goto('/strategies')
  await historical(page).locator('.tl-catalog__meta').click()
  await expect(page).toHaveURL(/\/profiles$/)
  await expect(historical(page).locator('.tl-catalog__meta a')).toHaveCount(0)
})

test('pending and unavailable evidence are displayed as missing, never zero returns', async ({ page }) => {
  await mockCatalog(page)
  await page.goto('/strategies')
  for (const name of ['AI Momentum & Technical Breakout', 'Historical Data Unavailable']) {
    const row = page.getByTestId('community-catalog-row').filter({ has: page.getByRole('link', { name, exact: true }) })
    await expect(row.locator('td').nth(2)).toHaveText('—')
    await expect(row.locator('.tl-catalog__meta')).not.toBeEmpty()
  }
})
