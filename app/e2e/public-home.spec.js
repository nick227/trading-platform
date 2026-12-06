import { test, expect } from '@playwright/test'

const author = (handle, name) => ({ handle, name, methodology: null, mentality: null })
const PULSE = {
  asOfSession: '2026-12-05',
  lastResearchSession: '2026-12-04',
  publications: [
    { id: 'f1', slug: 'cost-8-k', title: 'COST 8-K filing is the key new evidence for business review', claim: 'The November 10 8-K is the most relevant new evidence for Costco.', symbol: 'COST', session: '2026-12-04', status: 'published', corrected: false, author: author('eleanor', 'Eleanor') },
    { id: 'f2', slug: 'risk-off', title: 'Risk-off macro regime confirmed by volatility and trend signals', claim: 'Mild contango, the normal shape.', symbol: null, session: '2026-12-04', status: 'published', corrected: true, author: author('victor', 'Victor') },
    { id: 'f3', slug: 'nvda', title: 'NVDA normal move size and exit implication', claim: 'A weekly range, not a direction.', symbol: 'NVDA', session: '2026-12-04', status: 'published', corrected: false, author: author('adrian', 'Adrian') },
    { id: 'f4', slug: 'momentum', title: 'Engine registry has rejected all standard mega-cap momentum hypotheses', claim: 'Every standard hypothesis was tested and rejected.', symbol: null, session: '2026-12-04', status: 'published', corrected: false, author: author('julian', 'Julian') },
  ],
  upcoming: [
    { id: 'w1', handle: 'maya', name: 'Maya', title: 'ORCL Q2 2027 earnings report', symbol: 'ORCL', eventDate: '2026-12-09', eventDateBasis: 'estimated' },
    { id: 'w2', handle: 'victor', name: 'Victor', title: 'December CPI release', symbol: null, eventDate: '2026-12-12', eventDateBasis: 'estimated' },
  ],
  checks: [{ id: 'w3', handle: 'adrian', name: 'Adrian', title: 'NVDA weekly range', symbol: 'NVDA', eventDate: '2026-12-11', check: { symbol: 'NVDA', lower: 123.04, upper: 156.41 } }],
  perspectives: ['evelyn', 'marcus', 'julian', 'claire', 'adrian', 'maya', 'victor', 'eleanor'].map((h) => ({
    handle: h, name: h.charAt(0).toUpperCase() + h.slice(1), methodology: 'Method', stance: `${h} sees no validated directional edge this week.`, posture: 'neutral', horizon: 'Month ahead', session: '2026-12-04',
  })),
  investigations: [],
  longView: [],
  debates: [{ challengeId: 'c1', challenger: 'marcus', challengerName: 'Marcus', session: '2026-12-04', status: 'open', argument: 'None of the engine findings support a predictive signal.', target: { owner: 'evelyn', title: 'Core index exposure minimized' }, targetName: 'Evelyn', replies: [] }],
  wrong: [{ kind: 'correction', handle: 'victor', name: 'Victor', session: '2026-12-05', title: 'Risk-off macro regime confirmed by volatility and trend signals', detail: 'A VIX/VIX3M ratio of 0.96 is contango.' }],
  resolved: [],
}
const ACCURACY = { session: '2026-12-01', target: 0.8, backtest: [{ horizonSessions: 5, coverage80: 0.792, testDates: 51 }], live: [] }
const json = (data) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) })

async function mockPublicData(page) {
  await page.route('**/api/public/profiles/research-pulse', (route) => route.fulfill(json(PULSE)))
  await page.route('**/api/alpha-engine/public/accuracy', (route) => route.fulfill(json(ACCURACY)))
}

for (const width of [320, 375, 768, 1024, 1440]) {
  test(`research front page reads cleanly with zero overflow at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    await mockPublicData(page)
    await page.goto('/')

    const front = page.getByTestId('research-front')
    await expect(front.getByRole('link', { name: /COST 8-K filing is the key new evidence/ })).toHaveAttribute('href', '/research/f1/cost-8-k')
    await expect(front).toContainText('session of Friday, December 4')
    await expect(front).toContainText('ORCL Q2 2027 earnings report')
    await expect(front.getByRole('img', { name: /Adrian's expectation for NVDA: 80% range 123.0 to 156.4/ })).toBeVisible()
    await expect(front.locator('.rk-perspective')).toHaveCount(8)
    await expect(front).toContainText('None of the engine findings support a predictive signal.')
    await expect(front).toContainText('79.2%')
    await expect(front.getByRole('link', { name: 'Create free account' }).first()).toHaveAttribute('href', '/register')

    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
    if (width === 1440 || width === 375) {
      await page.screenshot({ path: testInfo.outputPath(`research-front-guest-${width}.png`), fullPage: true })
    }
  })
}

test('the front page aligns with the navigation container', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockPublicData(page)
  await page.goto('/')
  await expect(page.locator('.rk-perspective')).toHaveCount(8)

  const b = await page.evaluate(() => {
    const nav = document.querySelector('.tl-nav-inner')
    const s = getComputedStyle(nav)
    const n = nav.getBoundingClientRect()
    const m = document.querySelector('.rk-front__masthead').getBoundingClientRect()
    return { navLeft: n.left + parseFloat(s.paddingLeft), navRight: n.right - parseFloat(s.paddingRight), left: m.left, right: m.right }
  })
  expect(Math.abs(b.left - b.navLeft)).toBeLessThanOrEqual(80)
  expect(b.right).toBeLessThanOrEqual(b.navRight + 1)
})

test('a signed-in visitor reaches the front page from the masthead and returns to the portfolio from the nav', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockPublicData(page)
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'usr_e2e', fullName: 'Ada Lovelace', email: 'ada@example.test' }) })
  )
  await page.route('**/api/account/broker-credentials', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ connected: false, paper: true, mode: 'paper_daily' }) })
  )
  await page.route('**/api/account/valuation*', (route) =>
    route.fulfill(json({ source: 'simulated', simulated: true, startingCash: 10000, equity: 10000, cash: 10000, marketValue: 0, totalPnl: 0, realizedPnl: 0, unrealizedPnl: 0, totalPnlPct: 0, fillCount: 0, positions: [], unpricedSymbols: [], valuationComplete: true }))
  )
  await page.route('**/api/bots', (route) => route.fulfill(json([])))
  await page.route('**/api/executions*', (route) => route.fulfill(json([])))
  await page.route('**/api/community/**', (route) => route.fulfill(json([])))
  await page.route('**/api/portfolios', (route) => route.fulfill(json([])))

  await page.goto('/portfolio')
  await expect(page.getByTestId('portfolio-page')).toBeVisible()
  await page.getByRole('link', { name: 'TradeLoom home' }).click()
  await expect(page).toHaveURL(/\/$/)
  const front = page.getByTestId('research-front')
  await expect(front.getByRole('link', { name: /COST 8-K filing/ })).toBeVisible()
  await expect(front.getByRole('link', { name: 'Create free account' })).toHaveCount(0)

  // Portfolio lives in the nav; the front page does not repeat it.
  await expect(front.getByRole('link', { name: 'Open your portfolio' })).toHaveCount(0)
  await page.getByRole('navigation').getByRole('link', { name: 'Portfolio', exact: true }).click()
  await expect(page).toHaveURL(/\/portfolio$/)
  await page.goto('/login')
  await expect(page).toHaveURL(/\/portfolio$/)
})
