import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { get, getPage } from '../../../api/client'
import { AppShell } from '../../../app/AppShell'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../app/pagePrefetch', () => ({ prefetchByPath: vi.fn() }))

const authState = {
  user: null,
  sessionLoading: false,
  brokerStatus: null,
  brokerStatusLoading: false,
  brokerStatusError: false,
  login: vi.fn(),
  register: vi.fn(),
}

vi.mock('../../../app/AuthProvider', () => ({ useAuth: () => authState }))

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
    templateId: 'tmpl_ai_catalyst_momentum',
    botId: 'bot_legacy_duplicate',
    name: 'AI Momentum & Technical Breakout',
    kind: 'ai',
    status: 'running',
    historyState: 'no_trades',
    startingCapital: 10000,
    equity: 10000,
    returnPct: 0,
    transactionCount: 0,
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
    simulatedCapital: 10000,
    transactionCount: 2,
    publishedResearchCount: 2,
  },
  {
    id: 'prof_agent',
    handle: 'alpha-scout',
    displayName: 'Alpha Scout',
    profileKind: 'agent',
    headline: 'Member-published research agent',
    methodologyTags: ['Hypothesis-seeking'],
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

function mockPublicApis({ failAll = false } = {}) {
  get.mockImplementation(async (path) => {
    if (failAll && (path.startsWith('/public/') || path.startsWith('/alpha-engine/public/'))) {
      throw Object.assign(new Error('HTTP 503'), { status: 503 })
    }
    if (path === '/public/platform-bots') return { asOf: '2026-12-01', bots: SAMPLE_BOTS }
    if (path === '/public/profiles') return { profiles: SAMPLE_PROFILES }
    if (path === '/public/profiles/feed') return { items: SAMPLE_FEED }
    if (path === '/public/strategies') return SAMPLE_STRATEGIES
    if (path === '/public/buy-lists') return { buyLists: SAMPLE_LISTS }
    if (path === '/alpha-engine/public/accuracy') return SAMPLE_ACCURACY
    if (path === '/account/valuation') {
      return {
        source: 'simulator',
        simulated: true,
        startingCash: 100000,
        cash: 100000,
        marketValue: 0,
        equity: 100000,
        totalPnl: 0,
        totalPnlPct: 0,
        realizedPnl: 0,
        unrealizedPnl: 0,
        fillCount: 0,
        positions: [],
        unpricedSymbols: [],
        valuationComplete: true,
      }
    }
    if (path === '/bots' || path === '/community/syncs' || path === '/community/saved-buy-lists' || path === '/portfolios') return []
    if (path === '/community/workspace') return { profiles: [] }
    return {}
  })
  getPage.mockResolvedValue({ data: [], pagination: { hasMore: false, nextCursor: null } })
}

function renderAt(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell />
    </MemoryRouter>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  authState.user = null
  authState.sessionLoading = false
  authState.brokerStatus = null
  mockPublicApis()
})

afterEach(() => {
  cleanup()
})

describe('PublicHome & Routing', () => {
  it('renders guest homepage at / with Create Free Account, Login, Free Beta messaging, and deduplicated stats', async () => {
    renderAt('/')
    expect(screen.getByTestId('public-home')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Automated stock trading and market research, built in the open.' })).toBeInTheDocument()

    const heroActions = screen.getByTestId('home-hero-actions')
    expect(within(heroActions).getByRole('link', { name: 'Create Free Account' })).toHaveAttribute('href', '/register')
    expect(within(heroActions).getByRole('link', { name: 'Login' })).toHaveAttribute('href', '/login')
    expect(screen.queryByRole('link', { name: 'Open Portfolio' })).not.toBeInTheDocument()
    expect(screen.getByTestId('free-beta-notice')).toHaveTextContent(/Free during beta/i)

    await waitFor(() => {
      expect(screen.getByTestId('stat-active-programs')).toHaveTextContent('2')
    })
    expect(screen.getByTestId('stat-recorded-fills')).toHaveTextContent('6')
    expect(screen.getByTestId('stat-public-profiles')).toHaveTextContent('5')
    expect(screen.getByTestId('stat-weekly-coverage')).toHaveTextContent('79.2%')
  })

  it('keeps authenticated users on / with Open Portfolio instead of registration controls, and masthead navigates to /', async () => {
    authState.user = { id: 'usr_1', fullName: 'Ada Lovelace' }
    authState.brokerStatus = { connected: true, paper: true }

    renderAt('/portfolio')
    expect(await screen.findByTestId('portfolio-page')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'TradeLoom home' }))
    const home = await screen.findByTestId('public-home')
    expect(home).toBeInTheDocument()

    const heroActions = screen.getByTestId('home-hero-actions')
    expect(within(heroActions).getByRole('link', { name: 'Open Portfolio' })).toHaveAttribute('href', '/portfolio')
    expect(screen.queryByRole('link', { name: 'Create Free Account' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Login' })).not.toBeInTheDocument()

    const closing = screen.getByTestId('home-closing-cta')
    expect(within(closing).getByRole('link', { name: 'Open Portfolio' })).toHaveAttribute('href', '/portfolio')
  })

  it('redirects authenticated visitors away from /auth and /login to /portfolio, and guests away from /portfolio to /auth', async () => {
    authState.user = { id: 'usr_1', fullName: 'Ada Lovelace' }
    renderAt('/login')
    expect(await screen.findByTestId('portfolio-page')).toBeInTheDocument()

    cleanup()
    authState.user = null
    renderAt('/portfolio')
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('opens the registration form when visiting /register and renders / independently of sessionLoading', async () => {
    renderAt('/register')
    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument()

    cleanup()
    authState.sessionLoading = true
    renderAt('/')
    expect(screen.getByTestId('public-home')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByTestId('stat-active-programs')).toHaveTextContent('2')
    })
  })

  it('supports Recent Activity, Autonomous Programs, How TradeLoom works, Personalities, and Alpha Engine tabs', async () => {
    renderAt('/')
    const timeline = await screen.findByTestId('living-timeline')
    expect(timeline).toHaveTextContent('AI Momentum & Technical Breakout')
    expect(timeline).toHaveTextContent('Energy margin dispersion across large-cap transport')
    expect(timeline).toHaveTextContent('Core Quality Watchlist')

    fireEvent.click(screen.getByRole('tab', { name: /Autonomous Programs/ }))
    const ledger = screen.getByTestId('program-ledger')
    expect(ledger).toHaveTextContent('AI Momentum & Technical Breakout')
    expect(ledger).toHaveTextContent('Trend hold')
    fireEvent.click(within(ledger).getByRole('button', { name: 'Trend hold' }))
    expect(screen.getByTestId('program-inspector')).toHaveTextContent('No trades yet')

    fireEvent.click(screen.getByTestId('network-node-paper-portfolios'))
    expect(screen.getByTestId('network-inspector')).toHaveTextContent('Paper Portfolios')
    expect(screen.getByTestId('network-inspector')).toHaveTextContent('6')

    const personalities = screen.getByTestId('featured-personalities')
    const cards = within(personalities).getAllByTestId('personality-card')
    expect(cards).toHaveLength(4)
    expect(personalities).not.toHaveTextContent('[object Object]')
    const evelynCard = within(personalities).getByText('Evelyn').closest('article')
    expect(within(evelynCard).getByRole('link', { name: /Inspect bot/ })).toHaveAttribute('href', '/u/evelyn')

    expect(screen.getByTestId('lab-exp-001')).toHaveTextContent('81.9%')
    fireEvent.click(screen.getByRole('tab', { name: 'Strategy Comparisons' }))
    expect(screen.getByTestId('lab-exp-002')).toHaveTextContent('+54.20%')
    fireEvent.click(screen.getByRole('tab', { name: 'Rejected Ideas' }))
    expect(screen.getByTestId('lab-exp-003')).toHaveTextContent('Wikipedia attention')
  })

  it('degrades gracefully when all public APIs fail without blocking registration actions', async () => {
    mockPublicApis({ failAll: true })
    renderAt('/')

    await waitFor(() => {
      expect(screen.getByTestId('intelligence-dashboard')).toHaveTextContent('Platform activity is temporarily unavailable.')
    })
    expect(screen.getByTestId('stat-active-programs')).toHaveTextContent('—')
    expect(screen.getByTestId('stat-recorded-fills')).toHaveTextContent('—')
    expect(screen.getByTestId('stat-public-profiles')).toHaveTextContent('—')
    expect(screen.getByTestId('stat-weekly-coverage')).toHaveTextContent('—')
    expect(screen.getByRole('region', { name: 'Meet the AI bots' })).toHaveTextContent('Public personality profiles are temporarily unavailable.')
    expect(within(screen.getByTestId('home-hero-actions')).getByRole('link', { name: 'Create Free Account' })).toBeVisible()
  })
})
