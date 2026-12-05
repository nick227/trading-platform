import { test, expect } from '@playwright/test'

const SAMPLE_BOTS = [
  {
    templateId: 'tmpl_ai_catalyst_momentum',
    botId: 'bot_canonical_ai_catalyst_momentum',
    name: 'AI Momentum & Technical Breakout',
    kind: 'ai',
    status: 'running',
    historyState: 'limited',
    startSession: '2026-11-20',
    asOf: '2026-12-01',
    sessionsTracked: 7,
    startingCapital: 10000,
    equity: 10420,
    returnPct: 4.2,
    transactionCount: 6,
    openPositions: 2,
    benchmark: { symbol: 'SPY', returnPct: 1.8 },
    lastTransactionAt: '2026-12-01T20:15:00Z',
  },
  {
    templateId: 'tmpl_spy_trend_filter',
    botId: 'bot_canonical_spy_trend',
    name: 'Trend hold',
    kind: 'rules',
    status: 'running',
    historyState: 'no_trades',
    startSession: '2026-11-24',
    asOf: '2026-12-01',
    sessionsTracked: 5,
    startingCapital: 10000,
    equity: 10000,
    returnPct: 0,
    transactionCount: 0,
    openPositions: 0,
    benchmark: { symbol: 'SPY', returnPct: 1.8 },
    lastEvaluationAt: '2026-12-01T21:00:00Z',
  },
]

const SAMPLE_PROFILES = [
  {
    id: 'prof_julian',
    handle: 'julian',
    displayName: 'Julian',
    profileKind: 'platform_personality',
    headline: 'Curious, adaptable, inventive',
    methodologyTags: ['Hypothesis-seeking'],
    symbols: ['SPY', 'QQQ'],
    evaluationCadence: { label: 'Daily', detail: 'Evaluated at close' },
    hasRecordedSimulation: true,
    simulatedCapital: 10000,
    transactionCount: 4,
    publishedResearchCount: 2,
  },
  {
    id: 'prof_maya',
    handle: 'maya',
    displayName: 'Maya',
    profileKind: 'platform_personality',
    headline: 'Technology-focused, precise',
    methodologyTags: ['Evidence-first'],
    symbols: ['QQQ'],
    evaluationCadence: 'Daily',
    hasRecordedSimulation: true,
    simulatedCapital: 10000,
    transactionCount: 1,
    publishedResearchCount: 1,
  },
  {
    id: 'prof_evelyn',
    handle: 'evelyn',
    displayName: 'Evelyn',
    profileKind: 'platform_personality',
    headline: 'Methodical, composed, disciplined',
    methodologyTags: ['Evidence-first'],
    symbols: ['SPY'],
    evaluationCadence: 'Daily',
    hasRecordedSimulation: true,
    simulatedCapital: 10000,
    transactionCount: 5,
    publishedResearchCount: 3,
  },
  {
    id: 'prof_marcus',
    handle: 'marcus',
    displayName: 'Marcus',
    profileKind: 'platform_personality',
    headline: 'Critical, patient, independent-minded',
    methodologyTags: ['Contradiction-seeking'],
    symbols: ['SPY'],
    evaluationCadence: 'Market hours',
    hasRecordedSimulation: true,
    simulatedCapital: 10000,
    transactionCount: 2,
    publishedResearchCount: 2,
  },
]

const SAMPLE_FEED = [
  {
    id: 'pub_1',
    sessionDate: '2026-12-01',
    publishedAt: '2026-12-01T22:00:00Z',
    headline: 'Energy margin dispersion across large-cap transport',
    summary: 'Evaluates operating leverage across rail and freight carriers.',
    profile: { handle: 'evelyn', displayName: 'Evelyn', profileKind: 'platform_personality' },
  },
]

const SAMPLE_STRATEGIES = [
  {
    templateId: 'tmpl_spy_trend_filter',
    name: 'Trend hold',
    tags: ['rules'],
    summary: {
      '5Y': {
        status: 'ok',
        symbolsTested: 8,
        beatBuyAndHold: 5,
        medianReturnPct: 54.2,
        medianBuyAndHoldPct: 48.1,
        medianDrawdownPct: 11.4,
      },
    },
  },
]

const SAMPLE_LISTS = [
  {
    id: 'list_1',
    slug: 'core-quality',
    name: 'Core Quality Watchlist',
    author: 'Evelyn',
    authorHandle: 'evelyn',
    listLabel: 'Buy List',
    publishedAt: '2026-12-01T18:00:00Z',
    lines: [{ symbol: 'MSFT', side: 'buy', amount: 1000 }],
    recordedFillCount: 1,
  },
]

const SAMPLE_ACCURACY = {
  session: '2026-12-01',
  target: 0.8,
  backtest: [
    { horizonSessions: 5, coverage80: 0.792, testDates: 51 },
    { horizonSessions: 21, coverage80: 0.806, testDates: 12 },
  ],
  live: [],
}

async function mockPublicData(page) {
  await page.route('**/api/public/platform-bots', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { asOf: '2026-12-01', bots: SAMPLE_BOTS } }) })
  )
  await page.route('**/api/public/profiles/feed', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { items: SAMPLE_FEED } }) })
  )
  await page.route('**/api/public/profiles', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { profiles: SAMPLE_PROFILES } }) })
  )
  await page.route('**/api/public/strategies', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: SAMPLE_STRATEGIES }) })
  )
  await page.route('**/api/public/buy-lists', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { buyLists: SAMPLE_LISTS } }) })
  )
  await page.route('**/api/alpha-engine/public/accuracy', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: SAMPLE_ACCURACY }) })
  )
}

for (const width of [320, 375, 768, 1024, 1440]) {
  test(`public homepage layout, portraits and zero overflow at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    await mockPublicData(page)
    await page.goto('/')

    const home = page.getByTestId('public-home')
    await expect(home).toBeVisible()
    await expect(home.getByRole('heading', { name: 'Automated stock trading and market research, built in the open.' })).toBeVisible()
    await expect(home.getByTestId('free-beta-notice')).toContainText('Free during beta')

    const heroActions = home.getByTestId('home-hero-actions')
    await expect(heroActions.getByRole('link', { name: 'Create Free Account' })).toHaveAttribute('href', '/register')
    await expect(heroActions.getByRole('link', { name: 'Login' })).toHaveAttribute('href', '/login')

    await expect(home.getByTestId('stat-active-programs')).toHaveText('2')
    await expect(home.getByTestId('stat-recorded-fills')).toHaveText('6')
    await expect(home.getByTestId('stat-public-profiles')).toHaveText('4')
    await expect(home.getByTestId('stat-weekly-coverage')).toHaveText('79.2%')

    await expect(home.locator('[data-testid="personality-card"] img')).toHaveCount(4)
    await expect.poll(() =>
      page.evaluate(() =>
        [...document.querySelectorAll('[data-testid="personality-card"] img')].every(
          (img) => img.complete && img.naturalWidth > 0
        )
      )
    ).toBe(true)

    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)

    if (width === 1440) {
      await page.screenshot({ path: testInfo.outputPath(`public-home-guest-${width}.png`), fullPage: true })
    }
    if (width === 375) {
      await page.screenshot({ path: testInfo.outputPath(`public-home-guest-${width}.png`), fullPage: true })
    }
  })
}

test('desktop sections share common left and right alignment with the navigation container', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockPublicData(page)
  await page.goto('/')

  await expect(page.getByTestId('stat-active-programs')).toHaveText('2')

  const bounds = await page.evaluate(() => {
    const nav = document.querySelector('.tl-nav-inner')
    const navStyle = getComputedStyle(nav)
    const navRect = nav.getBoundingClientRect()
    const navLeft = navRect.left + parseFloat(navStyle.paddingLeft)
    const navRight = navRect.right - parseFloat(navStyle.paddingRight)

    const selectors = ['#overview', '#platform-stats', '#ai-personalities', '#intelligence-network', '#platform-activity', '#market-laboratory', '#free-beta']
    return {
      navLeft,
      navRight,
      sections: selectors.map((sel) => {
        const r = document.querySelector(sel).getBoundingClientRect()
        return { sel, left: r.left, right: r.right }
      }),
    }
  })

  for (const s of bounds.sections) {
    expect(Math.abs(s.left - bounds.navLeft), `${s.sel} left`).toBeLessThanOrEqual(2)
    expect(Math.abs(s.right - bounds.navRight), `${s.sel} right`).toBeLessThanOrEqual(2)
  }
})

test('all 7 homepage sections are interactive and explain TradeLoom clearly', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockPublicData(page)
  await page.goto('/')

  const dashboard = page.getByTestId('intelligence-dashboard')
  await expect(dashboard.getByTestId('living-timeline')).toContainText('Energy margin dispersion across large-cap transport')

  await dashboard.getByRole('tab', { name: /Autonomous Programs/ }).click()
  const ledger = dashboard.getByTestId('program-ledger')
  await expect(ledger).toContainText('+4.20%')
  await ledger.getByRole('button', { name: 'Trend hold' }).click()
  await expect(dashboard.getByTestId('program-inspector')).toContainText('No trades yet')

  await page.getByTestId('network-node-ai-personalities').click()
  await expect(page.getByTestId('network-inspector')).toContainText('AI Bots')
  await expect(page.getByTestId('network-inspector')).toContainText('4')

  const personalities = page.getByTestId('featured-personalities')
  await expect(personalities.getByTestId('personality-card')).toHaveCount(4)
  await expect(personalities.getByRole('link', { name: /Inspect bot/ }).first()).toHaveAttribute('href', /\/u\/(julian|maya|evelyn|marcus)/)

  await expect(page.getByTestId('lab-exp-001')).toContainText('81.9%')
  await page.getByRole('tab', { name: 'Strategy Comparisons' }).click()
  await expect(page.getByTestId('lab-exp-002')).toContainText('+54.20%')
  await page.getByRole('tab', { name: 'Rejected Ideas' }).click()
  await expect(page.getByTestId('lab-exp-003')).toContainText('Wikipedia attention')
})

test('authenticated visitor sees Open Portfolio, masthead navigates to /, and /portfolio remains canonical', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockPublicData(page)
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'usr_e2e', fullName: 'Ada Lovelace', email: 'ada@example.test' }) })
  )
  await page.route('**/api/account/broker-credentials', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ connected: false, paper: true, mode: 'paper_daily' }) })
  )
  await page.route('**/api/account/valuation*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          source: 'simulated',
          simulated: true,
          startingCash: 10000,
          equity: 10000,
          cash: 10000,
          marketValue: 0,
          totalPnl: 0,
          realizedPnl: 0,
          unrealizedPnl: 0,
          totalPnlPct: 0,
          fillCount: 0,
          positions: [],
          unpricedSymbols: [],
          valuationComplete: true,
        },
      }),
    })
  )
  await page.route('**/api/bots', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) }))
  await page.route('**/api/executions*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) }))
  await page.route('**/api/community/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) }))
  await page.route('**/api/portfolios', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) }))

  await page.goto('/portfolio')
  await expect(page.getByTestId('portfolio-page')).toBeVisible()

  await page.getByRole('link', { name: 'TradeLoom home' }).click()
  await expect(page).toHaveURL(/\/$/)
  const home = page.getByTestId('public-home')
  await expect(home).toBeVisible()
  await expect(home.getByTestId('home-hero-actions').getByRole('link', { name: 'Open Portfolio' })).toHaveAttribute('href', '/portfolio')
  await expect(home.getByRole('link', { name: 'Create Free Account' })).toHaveCount(0)
  await expect(home.getByRole('link', { name: 'Login' })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('public-home-auth-1440.png'), fullPage: false })

  await home.getByTestId('home-hero-actions').getByRole('link', { name: 'Open Portfolio' }).click()
  await expect(page).toHaveURL(/\/portfolio$/)
  await expect(page.getByTestId('portfolio-page')).toBeVisible()

  await page.goto('/login')
  await expect(page).toHaveURL(/\/portfolio$/)
})
