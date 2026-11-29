import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { get } from '../../../api/client'
import StrategyWorkshop from '../StrategyWorkshop'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const catalog = {
  ruleBased: [
    { id: 'tmpl_dca', name: 'DCA Accumulator', botType: 'rule_based', config: { direction: 'buy', tickers: ['SPY'], allocatedAmount: 5000 }, rules: [{ type: 'cooldown', config: { windowMs: 86_400_000 } }] },
    { id: 'tmpl_research', name: 'Alpha Research Follower', botType: 'rule_based', config: { signalSource: 'alpha_research', tickers: ['SPY'] }, rules: [] },
  ],
  strategyBased: [],
}
const platform = [
  { id: 'tmpl_dca', results: { bots: 1, runningBots: 1, users: 1, fills: 2, closedTrades: 0, wins: 0, winRate: null, realizedPnl: 0, unrealizedPnl: -52.12, totalPnl: -52.12, capitalInUse: 1431.74, symbols: ['SPY'], firstSession: '2026-11-19', lastSession: '2026-11-19', fillSource: 'simulator', pricesAsOf: '2026-11-20' }, research: null },
  {
    id: 'tmpl_research',
    results: { bots: 0, runningBots: 0, users: 0, fills: 0, closedTrades: 0, wins: 0, winRate: null, realizedPnl: null, unrealizedPnl: null, totalPnl: null, symbols: [] },
    research: { model: 'trend_momentum_v1', horizon: '5d', observedAt: '2026-11-19T00:00:00Z', mode: 'historical_replay', edgeOverBaseline: false, genuineOutOfSample: false, verified: true, holdout: { hitRate: 0.487, baselineRate: 0.503, samples: 1260, start: '2026-05-15', end: '2026-11-12' } },
  },
]

const ok = (o) => ({ status: 'ok', symbolsTested: 10, symbolsTraded: 10, beatBuyAndHold: 2, worstDrawdownPct: 18.4, trades: 50, ...o })
const evidence = [
  { templateId: 'tmpl_dca', asOf: '2026-11-20', windows: { '5Y': ok({ medianReturnPct: 31.2, medianBuyAndHoldPct: 88.5 }), '1Y': ok({ medianReturnPct: -2.1, medianBuyAndHoldPct: 4 }), forward: { status: 'awaiting_sessions', symbolsTested: 0 } } },
  { templateId: 'tmpl_research', asOf: '2026-11-20', windows: { '5Y': { status: 'not_backtestable', symbolsTested: 0 }, '1Y': { status: 'not_backtestable', symbolsTested: 0 }, forward: { status: 'not_backtestable', symbolsTested: 0 } } },
]

function mockApi({ platformRows = platform, catalogData = catalog, evidenceRows = evidence } = {}) {
  get.mockImplementation(async (path, params = {}) => {
    if (path === '/public/strategies') return evidenceRows
    if (path === '/bots/catalog') return catalogData
    if (path === '/strategies/platform') { if (platformRows instanceof Error) throw platformRows; return platformRows }
    if (path === '/ai/personal-trader') return { lifecycle: { badge: 'Ready', headline: 'Configured', whatHappensNext: 'The next paper session.' }, configured: true, bot: { enabled: true, personalMandate: { riskProfile: 'balanced', sectors: ['Technology'], approvalMode: 'paper_veto_1s' } }, portfolio: { startingCash: 10000 }, options: { riskProfiles: [], sectors: [], approvalModes: [] } }
    if (path === '/executions') return []
    if (/^\/bots\/[^/]+\/events$/.test(path)) return params.type ? [] : []
    throw new Error(`unexpected GET ${path}`)
  })
}

const renderPage = (path = '/strategies') => render(<MemoryRouter initialEntries={[path]}><StrategyWorkshop /></MemoryRouter>)

beforeEach(() => vi.clearAllMocks())

describe('Strategies for a signed-in person', () => {
  it('lists flat cards with no collapsible details', async () => {
    mockApi()
    renderPage()
    const cards = await screen.findAllByTestId('featured-bot')
    expect(cards).toHaveLength(2)
    expect(document.querySelector('[aria-expanded]')).toBeNull()
    expect(screen.queryByText('At most one trade per symbol per day')).not.toBeInTheDocument()
    expect(screen.queryByText(/median vs/)).not.toBeInTheDocument()
    expect(cards[0]).not.toHaveTextContent('$52')
    expect(document.querySelectorAll('.tl-strategy-card')).toHaveLength(3)
  })

  it('uses the published name as the title, links it and View details to the strategy page and offers a real Add this bot button', async () => {
    mockApi()
    renderPage()
    const [dca] = await screen.findAllByTestId('featured-bot')
    expect(within(dca).getByRole('heading', { name: 'DCA Accumulator' })).toBeInTheDocument()
    expect(within(dca).getByRole('link', { name: 'DCA Accumulator' })).toHaveAttribute('href', '/strategies/tmpl_dca')
    expect(within(dca).getByRole('link', { name: /View details/ })).toHaveAttribute('href', '/strategies/tmpl_dca')
    expect(within(dca).getByRole('link', { name: 'Add this bot' })).toHaveAttribute('href', '/bots/new?template=tmpl_dca')
    expect(dca).toHaveTextContent('Buys a stock you choose on a fixed schedule — once every day, whatever the price.')
  })

  it('keeps a stock symbol through to the strategy page and the new bot', async () => {
    mockApi()
    renderPage('/strategies?symbol=nvda')
    const [dca] = await screen.findAllByTestId('featured-bot')
    expect(within(dca).getByRole('link', { name: /View details/ })).toHaveAttribute('href', '/strategies/tmpl_dca?symbol=NVDA')
    expect(within(dca).getByRole('link', { name: 'Add this bot' })).toHaveAttribute('href', '/bots/new?template=tmpl_dca&ticker=NVDA')
  })

  it('disables Add this bot for a strategy that cannot be configured', async () => {
    const ai = { id: 'tmpl_ai_catalyst_momentum', name: 'AI Momentum & Technical Breakout', botType: 'strategy_based', config: { signalSource: 'ai_catalyst_momentum' }, rules: [] }
    mockApi({ catalogData: { ruleBased: [], strategyBased: [ai] } })
    renderPage()
    const [card] = await screen.findAllByTestId('featured-bot')
    expect(card).toHaveTextContent('AI Momentum & Technical Breakout')
    expect(card).toHaveTextContent('AI-powered')
    expect(within(card).getByText('Not available to configure')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Add this bot' })).toBeDisabled()
    expect(within(card).getByRole('link', { name: /View details/ })).toHaveAttribute('href', '/strategies/tmpl_ai_catalyst_momentum')
  })

  it('sends the Personal AI Stock Trader to its own page for details and setup', async () => {
    mockApi()
    renderPage()
    const personal = await screen.findByTestId('personal-ai-strategy')
    expect(personal).toHaveTextContent('Personal AI Stock Trader')
    expect(within(personal).getByRole('link', { name: 'Personal AI Stock Trader' })).toHaveAttribute('href', '/ai-stock-trader#personal-ai-trader')
    expect(within(personal).getByRole('link', { name: /View details/ })).toHaveAttribute('href', '/ai-stock-trader#personal-ai-trader')
    expect(within(personal).getByRole('link', { name: 'Add this bot' })).toHaveAttribute('href', '/ai-stock-trader#personal-ai-trader')
  })

  it('has one blank Add bot action and leaves bots and activity to Portfolio', async () => {
    mockApi()
    renderPage()
    await screen.findAllByTestId('featured-bot')
    expect(screen.getAllByRole('link', { name: 'Add bot' })).toHaveLength(1)
    expect(screen.queryByRole('heading', { name: /My bots/ })).not.toBeInTheDocument()
    expect(get).not.toHaveBeenCalledWith('/bots')
  })

  it('reports when strategies cannot be loaded', async () => {
    get.mockRejectedValue(new Error('HTTP 500'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('Strategies couldn’t be loaded.')
  })
})
