import { test, expect } from '@playwright/test'

const adminUser = {
  id: 'usr_admin_qa',
  fullName: 'Admin QA',
  email: 'admin@tradeloom.test',
  role: 'admin',
}

const publicProfiles = [
  {
    id: 'prof_evelyn',
    handle: 'evelyn',
    displayName: 'Evelyn',
    profileKind: 'platform_personality',
    symbols: ['MSFT', 'GOOGL', 'UNP', 'COST', 'JPM', 'V', 'JNJ', 'PG'],
    openPositions: 3,
    simulatedCapital: 100000,
    hasRecordedSimulation: true,
    transactionCount: 42,
    evaluationCadence: { label: 'Daily', detail: 'Evaluated at close' },
    lastTransactionAt: '2026-12-02T14:50:00Z',
    lastEvaluationAt: '2026-12-03T21:30:00Z',
    latestEvaluation: {
      session: '2026-12-03',
      outcome: 'hold',
      reasonCode: 'hold_no_signal',
      humanSummary: 'Reviewed 8 curated symbols at close; no new qualifying entry.',
    },
    broadcasting: true,
    followerCount: 18,
    syncedCount: 7,
  },
  {
    id: 'prof_eleanor',
    handle: 'eleanor',
    displayName: 'Eleanor',
    profileKind: 'platform_personality',
    symbols: ['BRK.B', 'JNJ', 'PG', 'KO', 'WMT', 'PEP', 'MMM', 'ABT'],
    openPositions: 0,
    simulatedCapital: 100000,
    hasRecordedSimulation: true,
    transactionCount: 0,
    evaluationCadence: { label: 'Weekly', detail: 'Weekly post-close' },
    lastTransactionAt: null,
    lastEvaluationAt: '2026-12-03T21:30:00Z',
    latestEvaluation: {
      session: '2026-12-03',
      outcome: 'hold',
      reasonCode: 'cadence_not_due',
      humanSummary: 'Weekly schedule not due today; next scheduled check Friday post-close.',
      evaluatedAt: '2026-12-03T21:30:00Z',
    },
    broadcasting: true,
    followerCount: 9,
    syncedCount: 3,
  },
]

const eleanorProfileDetail = {
  profile: {
    id: 'prof_eleanor',
    handle: 'eleanor',
    displayName: 'Eleanor',
    profileKind: 'platform_personality',
    visibility: 'public',
    headline: 'Long-horizon capital preservation & intrinsic value research.',
    philosophy: 'Weekly disciplined reviews across defensive compounders.',
    methodologyTags: ['Weekly cadence', 'Value compounders', 'Low turnover'],
    broadcasting: true,
    broadcastingSince: '2026-11-01T00:00:00Z',
    starter: { symbols: ['BRK.B', 'JNJ', 'PG', 'KO', 'WMT'], methodology: 'Weekly value check' },
    followerCount: 9,
    syncedCount: 3,
  },
  viewerRelationship: { authenticated: true, isOwner: false, isFollowing: true, synced: false },
  capabilities: {
    follow: { available: true, requiresAuth: false },
    personalitySync: { available: true, broadcasting: true, synced: false, requiresAuth: false },
  },
  latestEvaluation: {
    session: '2026-12-03',
    outcome: 'hold',
    reasonCode: 'cadence_not_due',
    humanSummary: 'Weekly schedule not due on mid-week session',
    evaluatedAt: '2026-12-03T21:30:00Z',
  },
  recentEvaluations: [
    {
      id: 'ev_eleanor_1',
      session: '2026-12-03',
      evaluationKind: 'scheduled_ai_close',
      outcome: 'hold',
      reasonCode: 'cadence_not_due',
      humanSummary: 'Weekly schedule not due on mid-week session',
      evaluatedAt: '2026-12-03T21:30:00Z',
    },
  ],
  publishedResearch: [],
  schedules: [],
  runtimeSchedule: {
    cadence: 'weekly',
    evaluationLabel: 'Weekly after US close',
    settlementLabel: 'Next trading day market open',
  },
  bots: [],
  activity: [],
  receivedActivity: [],
  simulation: {
    name: 'Eleanor',
    status: 'running',
    startSession: '2026-11-20',
    asOf: '2026-12-03',
    sessionsTracked: 10,
    historyState: 'no_trades',
    startingCapital: 100000,
    equity: 100000,
    cash: 100000,
    returnPct: 0,
    benchmark: { symbol: 'SPY', returnPct: 1.4, curve: [] },
    realizedPnl: 0,
    unrealizedPnl: 0,
    maxDrawdownPct: 0,
    winRate: null,
    closedTrades: 0,
    transactionCount: 0,
    openPositions: 0,
    lastTransactionAt: null,
    lastEvaluationAt: '2026-12-03T21:30:00Z',
    positions: [],
    transactions: [],
    activity: [],
    latestEvaluation: {
      session: '2026-12-03',
      outcome: 'hold',
      reasonCode: 'cadence_not_due',
      humanSummary: 'Weekly schedule not due on mid-week session',
      evaluatedAt: '2026-12-03T21:30:00Z',
    },
  },
}

const momentumStrategyDetail = {
  templateId: 'tmpl_momentum_buy',
  name: 'Price trigger',
  tags: ['rules'],
  workshopAvailable: true,
  version: { id: 'sv_mom_buy_v1', current: true, backtestable: true, firstSession: '2021-12-01' },
  versions: [{ id: 'sv_mom_buy_v1', selected: true, current: true, firstSession: '2021-12-01' }],
  description: 'Buys liquid leaders after confirmed positive session momentum.',
  design: {
    objective: 'Capture sustained upward session momentum within 2% per-trade safety limits.',
    benchmark: 'Buy and hold per stock over identical sessions.',
    parameterBasis: 'Daily close evaluation with next-open paper settlement.',
  },
  definition: {
    config: { allocatedAmount: 100000, maxOrderNotional: 2000, direction: 'buy', symbols: ['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA'] },
    rules: [],
    parameters: {},
  },
  standard: { windows: ['5Y', '1Y', 'forward'] },
  summary: {
    '5Y': { status: 'ok', medianReturnPct: 14.2, medianBuyAndHoldPct: 12.1, beatBuyAndHold: 3, symbolsTested: 5, worstDrawdownPct: 9.8, trades: 73, symbolsTraded: 5, exits: 0, lowerDrawdownThanBuyAndHold: 4 },
  },
  results: [],
  assumptions: ['Simulated trades only; past results do not predict future returns.'],
}

const momentumBotDetail = {
  templateId: 'tmpl_momentum_buy',
  botId: 'bot_platform_momentum_buy',
  name: 'Price trigger (TradeLoom paper)',
  kind: 'rules',
  resultType: 'recorded_paper_trading',
  status: 'running',
  startSession: '2026-06-01',
  asOf: '2026-08-25',
  sessionsTracked: 60,
  historyState: 'established',
  startingCapital: 100000,
  equity: 104250,
  cash: 92250,
  returnPct: 4.25,
  benchmark: { symbol: 'SPY', returnPct: 2.9, curve: [] },
  realizedPnl: 1240,
  unrealizedPnl: 410,
  maxDrawdownPct: 1.85,
  winRate: 0.62,
  closedTrades: 8,
  transactionCount: 73,
  openPositions: 1,
  lastTransactionAt: '2026-08-24T14:50:00Z',
  lastEvaluationAt: '2026-08-25T21:15:00Z',
  latestEvaluation: {
    session: '2026-08-25',
    outcome: 'hold',
    reasonCode: 'price_change_rise_not_met',
    humanSummary: 'Checked 5 curated symbols at close; no price breakout threshold triggered.',
    evaluatedAt: '2026-08-25T21:15:00Z',
  },
  positions: [
    { symbol: 'NVDA', quantity: 10, avgCost: 115.9, mark: 120.0, marketValue: 12000, costBasis: 11590, unrealizedPnl: 410, unrealizedPct: 3.54 },
  ],
  transactions: [
    { id: 'tx_1', session: '2026-08-24', symbol: 'NVDA', side: 'buy', quantity: 10, price: 115.9, value: 1159, fees: 0, realizedPnl: null },
  ],
  curve: [
    { date: '2026-06-01', equity: 100000 },
    { date: '2026-07-15', equity: 102100 },
    { date: '2026-08-25', equity: 104250 },
  ],
  activity: [
    { at: '2026-08-25T21:15:00Z', kind: 'waiting', summary: 'Checked 5 curated symbols', reason: 'price_change_rise_not_met' },
  ],
}

const fleet15 = {
  total: 15,
  broadcastingCount: 15,
  counts: { active: 13, waiting: 1, blocked: 1, paused: 0, stopped: 0, failed: 0 },
  emergencyStop: { active: false, accounts: 15, accountsStopped: 0 },
  dependencies: { alphaPipelineEnabled: false },
  aiSpend: {
    period: '2026-12',
    providerConfigured: true,
    paidCallsEnabled: false,
    flagshipEnabled: false,
    flagship: { budgetCents: 500, spentCents: 0 },
    momentum: { cyclesLast30Days: 60, estimatedUsdLast30Days: 0.0124 },
  },
  bots: [
    {
      botId: 'bot_platform_take_profit_rebuy',
      name: 'Take profit and rebuy (TradeLoom paper)',
      templateId: 'tmpl_take_profit_rebuy',
      symbols: ['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA'],
      maxOrderNotional: 2000,
      cadence: 'daily',
      enabled: true,
      state: 'blocked',
      stateReason: 'exposure_warning',
      blockDiagnostics: 'Portfolio single-sector exposure limit active',
      portfolio: { cash: 96000 },
      fillCount: 10,
      pendingOrders: 0,
      realizedPnl: 315,
      lastEvaluation: { createdAt: '2026-12-03T21:15:00Z', detail: 'Evaluated 5 symbols; exposure guard active' },
      lastFill: { direction: 'buy', ticker: 'AAPL', simSession: '2026-12-01' },
      profile: { handle: 'take-profit-rebuy', broadcasting: true },
      recentEvaluations: [],
      recentExecutions: [],
      openPositions: {},
    },
    {
      botId: 'bot_platform_ai_eleanor',
      name: 'Eleanor · AI Paper',
      templateId: 'tmpl_ai_stock_trader',
      symbols: ['BRK.B', 'JNJ', 'PG', 'KO', 'WMT', 'PEP', 'MMM', 'ABT'],
      maxOrderNotional: 2000,
      cadence: 'weekly',
      enabled: true,
      state: 'waiting',
      stateReason: 'cadence_not_due',
      blockDiagnostics: null,
      portfolio: { cash: 100000 },
      fillCount: 12,
      pendingOrders: 0,
      realizedPnl: 145,
      lastEvaluation: { createdAt: '2026-12-03T21:30:00Z', detail: 'Weekly schedule check completed' },
      lastFill: { direction: 'buy', ticker: 'PG', simSession: '2026-11-28' },
      profile: { handle: 'eleanor', broadcasting: true },
      recentEvaluations: [],
      recentExecutions: [],
      openPositions: {},
    },
    {
      botId: 'bot_platform_momentum_buy',
      name: 'Price trigger (TradeLoom paper)',
      templateId: 'tmpl_momentum_buy',
      symbols: ['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA'],
      maxOrderNotional: 2000,
      cadence: 'daily',
      enabled: true,
      state: 'active',
      stateReason: null,
      portfolio: { cash: 92250 },
      fillCount: 73,
      pendingOrders: 0,
      realizedPnl: 1240,
      lastEvaluation: { createdAt: '2026-12-03T21:15:00Z', detail: 'Checked 5 symbols' },
      lastFill: { direction: 'buy', ticker: 'NVDA', simSession: '2026-12-02' },
      profile: null,
      recentEvaluations: [],
      recentExecutions: [],
      openPositions: {},
    },
  ],
}

async function mockV13AcceptanceApi(page) {
  await page.route('**/api/**', (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (!path.startsWith('/api/')) return route.continue()

    const send = (payload, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) })

    if (path === '/api/auth/me') return send(adminUser)
    if (path === '/api/account/broker-credentials') return send({ mode: 'paper_daily', connected: true, paper: true })

    if (request.method() === 'POST' && path === '/api/admin/platform-fleet/bot_platform_ai_eleanor/diagnostic-run') {
      return send({
        data: {
          botId: 'bot_platform_ai_eleanor',
          readiness: 'ready_weekly_hold',
          summary: 'Non-mutating check: 8 curated symbols fresh; weekly cadence next due Friday close.',
        },
      })
    }

    if (request.method() === 'POST' && path === '/api/admin/platform-fleet/experiments/compare') {
      return send({
        data: {
          comparisons: [
            {
              programId: 'bot_platform_ai_evelyn',
              name: 'Evelyn (AI Paper)',
              current: { fills: 21, fillsPerSession: 0.7, topRejectionReason: 'hold_no_signal', accountingPass: true },
              baseline: { fills: 42, fillsPerSession: 0.7 },
            },
            {
              programId: 'bot_platform_take_profit_rebuy',
              name: 'Take profit and rebuy',
              current: { fills: 5, fillsPerSession: 0.167, topRejectionReason: 'exposure_warning', accountingPass: true },
              baseline: { fills: 10, fillsPerSession: 0.167 },
            },
          ],
        },
      })
    }

    if (request.method() !== 'GET') {
      return send({ error: 'Read-only visual acceptance' }, 405)
    }

    if (path === '/api/public/profiles') return send({ data: { profiles: publicProfiles } })
    if (path === '/api/public/profiles/eleanor') return send({ data: eleanorProfileDetail })
    if (path === '/api/public/profiles/eleanor/calendar') return send({ data: { month: '2026-12', today: '2026-12-03', days: [] } })
    if (path === '/api/public/buy-lists') return send({ data: { buyLists: [] } })
    if (path === '/api/community/following') return send({ data: { profiles: [] } })
    if (path === '/api/public/platform-bots') return send({ data: { bots: [momentumBotDetail] } })
    if (path === '/api/public/platform-bots/tmpl_momentum_buy') return send({ data: momentumBotDetail })
    if (path === '/api/public/strategies') return send({ data: [momentumStrategyDetail] })
    if (path === '/api/public/strategies/tmpl_momentum_buy') return send({ data: momentumStrategyDetail })
    if (path === '/api/admin/overview') return send({ data: { emergencyStop: { active: false }, workers: { activeCount: 2, staleCount: 0 } } })
    if (path === '/api/admin/broker/fleet-status') return send({ data: null })
    if (path === '/api/admin/platform-fleet') return send({ data: fleet15 })

    return send({ data: [] })
  })
}

async function assertNoHorizontalOverflow(page, width, label) {
  const overflow = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    offenders: [...document.querySelectorAll('body *')]
      .filter((el) => {
        if (el.closest('.tl-community-table-wrap, .tl-admin-table-scroll, .tl-internal-scroll, .tl-nav-right')) return false
        const rect = el.getBoundingClientRect()
        return rect.width > 0 && rect.right > innerWidth + 1
      })
      .slice(0, 6)
      .map((el) => ({ tag: el.tagName.toLowerCase(), className: el.className, right: Math.round(el.getBoundingClientRect().right) })),
  }))
  expect(overflow.width, `${label} @ ${width}px offenders: ${JSON.stringify(overflow.offenders)}`).toBeLessThanOrEqual(width + 1)
}

for (const viewport of [
  { width: 1440, height: 900, label: 'desktop' },
  { width: 375, height: 812, label: 'mobile' },
]) {
  test(`v1.3 visual acceptance across Community, Profile, Program Detail & Admin Fleet (${viewport.label} ${viewport.width}px)`, async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await mockV13AcceptanceApi(page)
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))

    // 1. Community Directory (/profiles) — exact 6-column layout + zero-trade heartbeat
    await page.goto('/profiles')
    await expect(page.getByTestId('community-catalog')).toBeVisible()
    const headers = await page.locator('[data-testid="community-catalog"] thead th').allTextContents()
    expect(headers.map((h) => h.replace(/[↕↑↓]/g, '').trim())).toEqual([
      'Name',
      'Securities',
      'Amount',
      'Frequency',
      'Trades',
      'Last activity',
    ])
    await expect(page.getByText('Checked · Weekly schedule')).toBeVisible()
    await assertNoHorizontalOverflow(page, viewport.width, 'community')
    await page.screenshot({ path: testInfo.outputPath(`v13-community-${viewport.width}.png`), fullPage: true })

    // 2. Public Profile (/u/eleanor) — broadcasting default + Sync + evaluation heartbeat
    await page.goto('/u/eleanor')
    await expect(page.getByTestId('public-profile-page')).toBeVisible()
    await expect(page.getByTestId('profile-activity-heartbeat')).toContainText('Weekly schedule not due on mid-week session')
    await expect(page.getByText('Broadcasting', { exact: true })).toBeVisible()
    await expect(page.getByTestId('action-sync')).toBeVisible()
    await assertNoHorizontalOverflow(page, viewport.width, 'profile-eleanor')
    await page.screenshot({ path: testInfo.outputPath(`v13-profile-eleanor-${viewport.width}.png`), fullPage: true })

    // 3. Program Detail (/strategies/tmpl_momentum_buy) — recorded $100k performance + latest check
    await page.goto('/strategies/tmpl_momentum_buy')
    await expect(page.getByTestId('strategy-detail')).toBeVisible()
    await expect(page.getByTestId('recorded-performance')).toBeVisible()
    await expect(page.getByTestId('recorded-latest-check')).toContainText('Latest check')
    await expect(page.getByTestId('recorded-kpis')).toContainText('$100,000')
    await assertNoHorizontalOverflow(page, viewport.width, 'program-detail')
    await page.screenshot({ path: testInfo.outputPath(`v13-program-detail-${viewport.width}.png`), fullPage: true })

    // 4. Admin Fleet (/admin/fleet) — 15-program summary, non-mutating dry run & experiment comparison
    await page.goto('/admin/fleet')
    await expect(page.getByTestId('admin-fleet-page')).toBeVisible()
    await expect(page.getByText('15 broadcasting')).toBeVisible()
    await page.getByTestId('fleet-dryrun-bot_platform_ai_eleanor').click()
    await expect(page.getByTestId('fleet-diagnostic-panel-bot_platform_ai_eleanor')).toContainText('Non-mutating · 0 orders created')
    await page.getByRole('button', { name: 'Run 30 vs 60-session comparison' }).click()
    await expect(page.getByTestId('admin-fleet-experiments')).toContainText('Evelyn (AI Paper)')
    await assertNoHorizontalOverflow(page, viewport.width, 'admin-fleet')
    await page.screenshot({ path: testInfo.outputPath(`v13-admin-fleet-${viewport.width}.png`), fullPage: true })

    expect(errors, 'Unexpected pageerror exceptions').toEqual([])
  })
}
