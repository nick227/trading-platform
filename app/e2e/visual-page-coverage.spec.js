import { test, expect } from '@playwright/test'

// Unlike visual-geometry.spec.js, this covers a rendered React route with data.
// The public strategies screen requires no test account or trading backend.
const strategies = [
  {
    templateId: 'visual-audit-long-strategy',
    name: 'A deliberately long momentum strategy name to exercise responsive geometry',
    description: 'Checks the actual strategy cards, evidence columns and aligned gutters.',
    tags: [],
    windows: {
      '5Y': { status: 'ok', symbolsTested: 8, symbolsTraded: 7, beatBuyAndHold: 5, medianReturnPct: 12.5, medianBuyAndHoldPct: 9.1 },
      '1Y': { status: 'awaiting_sessions' },
    },
  },
  {
    templateId: 'visual-audit-ai',
    name: 'AI catalyst',
    tags: ['ai'],
    windows: { forward: { status: 'awaiting_sessions' } },
  },
]

for (const width of [320, 375, 768, 1024, 1440]) {
  test(`public Strategies renders without page overflow at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    await page.route('**/public/strategies*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(strategies) }),
    )
    await page.route('**/public/profiles*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ profiles: [] }) }),
    )
    await page.route('**/public/buy-lists*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ buyLists: [] }) }),
    )
    await page.route('**/public/platform-bots*', route => route.fulfill({ json: { bots: [] } }))
    await page.goto('/strategies')
    await expect(page).toHaveURL(/\/profiles/)
    await page.getByRole('tab', { name: 'Strategies', exact: true }).click()
    const screen = page.getByTestId('community-catalog')
    await expect(screen).toBeVisible()
    await expect(page.getByRole('link', { name: strategies[0].name })).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
    await page.getByRole('tab', { name: 'Strategies', exact: true }).click()
    await expect(page.getByRole('link', { name: strategies[1].name })).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
    await page.screenshot({ path: testInfo.outputPath(`strategies-${width}.png`), fullPage: true })
  })
}
