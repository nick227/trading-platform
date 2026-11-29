import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { get } from '../../../api/client'
import BotsPage from '../BotsPage'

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
  { templateId: 'tmpl_dca', name: 'DCA Accumulator', asOf: '2026-11-20', windows: { '5Y': ok({ medianReturnPct: 31.2, medianBuyAndHoldPct: 88.5 }), '1Y': ok({ medianReturnPct: -2.1, medianBuyAndHoldPct: 4 }), forward: { status: 'awaiting_sessions', symbolsTested: 0 } } },
  { templateId: 'tmpl_research', name: 'Alpha Research Follower', asOf: '2026-11-20', windows: { '5Y': { status: 'not_backtestable', symbolsTested: 0 }, '1Y': { status: 'not_backtestable', symbolsTested: 0 }, forward: { status: 'not_backtestable', symbolsTested: 0 } } },
]

const recordedDca = { templateId: 'tmpl_dca', name: 'DCA Accumulator', kind: 'rules', status: 'running', historyState: 'limited', startSession: '2026-11-30',
  sessionsTracked: 3, equity: 4950, returnPct: -1, transactionCount: 2, benchmark: { symbol: 'SPY', returnPct: 0.5 } }

function mockApi({ bots = [], platformRows = platform, catalogData = catalog, evidenceRows = evidence, recordedBots = [recordedDca] } = {}) {
  get.mockImplementation(async (path, params = {}) => {
    if (path === '/public/platform-bots') { if (recordedBots instanceof Error) throw recordedBots; return { bots: recordedBots } }
    if (path === '/public/strategies') return evidenceRows
    if (path === '/bots/catalog') return catalogData
    if (path === '/strategies/platform') { if (platformRows instanceof Error) throw platformRows; return platformRows }
    if (path === '/bots') return bots
    if (path === '/ai/personal-trader') return { lifecycle: { badge: 'Ready', headline: 'Configured', whatHappensNext: 'The next paper session.' }, configured: true, bot: { enabled: true, personalMandate: { riskProfile: 'balanced', sectors: ['Technology'], approvalMode: 'paper_veto_1s' } }, portfolio: { startingCash: 10000 }, options: { riskProfiles: [], sectors: [], approvalModes: [] } }
    if (path === '/executions') return []
    if (/^\/bots\/[^/]+\/events$/.test(path)) return params.type ? [] : []
    throw new Error(`unexpected GET ${path}`)
  })
}

const renderPage = (path = '/bots') => render(<MemoryRouter initialEntries={[path]}><BotsPage /></MemoryRouter>)

beforeEach(() => vi.clearAllMocks())

describe('BotsPage', () => {
  it('shows AI strategies on the shared card without offering unsupported customization', async () => {
    const ai = { id: 'tmpl_ai_catalyst_momentum', name: 'AI Momentum & Technical Breakout',
      botType: 'strategy_based', config: { signalSource: 'ai_catalyst_momentum' }, rules: [] }
    mockApi({
      catalogData: { ruleBased: [], strategyBased: [ai] },
      platformRows: [],
      evidenceRows: [{ templateId: ai.id, name: ai.name, tags: ['ai'], windows: { '5Y': { status: 'not_backtestable' }, forward: { status: 'awaiting_sessions' } } }],
    })
    renderPage()
    const [card] = await screen.findAllByTestId('featured-bot')
    expect(within(card).getByTestId('strategy-card')).toBeInTheDocument()
    expect(within(card).queryByRole('link', { name: 'Customize' })).not.toBeInTheDocument()
    expect(within(card).getByText('Not available to configure')).toBeInTheDocument()
  })

  it('reuses the public strategy card with the TradeLoom bot’s recorded results', async () => {
    mockApi()
    renderPage()
    const [dca, research] = await screen.findAllByTestId('featured-bot')
    expect(within(dca).getByTestId('strategy-card')).toBeInTheDocument()
    expect(within(dca).getByTestId('strategy-card-recorded')).toHaveTextContent('−1.00%')
    expect(within(research).getByTestId('strategy-card-recorded')).toHaveTextContent('No TradeLoom paper bot runs this strategy yet.')
    // Aggregated customer fills are no longer presented as strategy results.
    expect(dca).not.toHaveTextContent('$52.12')
    expect(within(dca).getByRole('link', { name: /View strategy/ })).toHaveAttribute('href', '/strategies/tmpl_dca')
  })

  it('keeps the configuration workflow: Customize opens the builder, carrying the selected stock', async () => {
    mockApi()
    renderPage('/bots?symbol=NVDA')
    const [dca] = await screen.findAllByTestId('featured-bot')
    expect(within(dca).getByRole('link', { name: 'Customize' })).toHaveAttribute('href', '/bots/new?template=tmpl_dca&ticker=NVDA')
  })

  it('omits recorded results quietly when they fail to load', async () => {
    mockApi({ recordedBots: new Error('HTTP 503') })
    renderPage()
    const [dca] = await screen.findAllByTestId('featured-bot')
    expect(within(dca).queryByTestId('strategy-card-recorded')).not.toBeInTheDocument()
    expect(within(dca).getByRole('link', { name: 'Customize' })).toBeInTheDocument()
  })

  it('opens a featured bot from a deep link and shows its research as historical replay', async () => {
    mockApi()
    renderPage('/bots?featured=tmpl_research')
    const research = await screen.findByTestId('featured-research')
    expect(research).toHaveTextContent('Correct predictions in a later test 48.7% vs 50.3% always-predict-up comparison (−1.6 pts)')
    expect(research).toHaveTextContent('Did not beat baseline')
    expect(research).toHaveTextContent('Historical replay research, separate from the results above.')
    expect(research).toHaveTextContent('Research is an input you can test, not a recommendation.')
  })

  it('removes generic promotional content and AI Trader route links', async () => {
    mockApi()
    renderPage()
    await screen.findAllByTestId('featured-bot')
    expect(document.querySelector('a[href^="/ai-stock-trader"]')).toBeNull()
    expect(screen.queryByText(/What automated systems have you configured/)).not.toBeInTheDocument()
    expect(screen.getAllByTestId('strategy-card')).toHaveLength(2)
  })

  it('displays AI and rule-based catalog entries as matching sibling cards', async () => {
    const ai = { id: 'tmpl_ai_catalyst_momentum', name: 'AI Momentum & Technical Breakout', botType: 'strategy_based', config: { signalSource: 'ai_catalyst_momentum' }, rules: [] }
    mockApi({ catalogData: { ruleBased: catalog.ruleBased, strategyBased: [ai] }, platformRows: [] })
    renderPage()
    const cards = await screen.findAllByTestId('featured-bot')
    expect(cards).toHaveLength(3)
    expect(cards.every(card => within(card).queryByTestId('strategy-card'))).toBe(true)
    expect(within(cards[2]).queryByRole('link', { name: 'Customize' })).not.toBeInTheDocument()
  })

  it('offers a personal AI trading card with real in-place controls and no AI Trader route link', async () => {
    mockApi()
    renderPage()
    const personal = await screen.findByTestId('personal-ai-strategy')
    expect(personal).toHaveTextContent('Personal AI Stock Trader')
    expect(personal).toHaveTextContent('AI-powered')
    expect(within(personal).queryByTestId('personal-ai-trader-card')).not.toBeInTheDocument()
    fireEvent.click(within(personal).getByRole('button', { name: /Personal AI Stock Trader/ }))
    expect(await within(personal).findByTestId('personal-ai-trader-card')).toBeInTheDocument()
    expect(within(personal).getByTestId('personal-trader-edit-btn')).toBeInTheDocument()
    expect(document.querySelector('a[href^="/ai-stock-trader"]')).toBeNull()
  })

  it('has exactly one Create action, and hides My bots and Activity for a new account', async () => {
    mockApi()
    renderPage()
    await screen.findAllByTestId('featured-bot')
    expect(screen.getAllByRole('link', { name: 'Add bot' })).toHaveLength(1)
    expect(screen.queryByRole('heading', { name: /My bots/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Activity' })).not.toBeInTheDocument()
  })

  it('shows my bots with the same row and Pause/Resume as Home, linking to the shared bot record', async () => {
    mockApi({ bots: [{ id: 'bot_1', name: 'SPY Accumulator', enabled: true, templateId: 'tmpl_dca', rules: [{ type: 'cooldown', config: { windowMs: 86_400_000 } }], config: { direction: 'buy', tickers: ['SPY'], allocatedAmount: 5000 }, performance: { realizedPnl: 0, unrealizedPnl: -52.12, totalPnl: -52.12 } }] })
    renderPage()
    const row = await screen.findByTestId('bot-card')
    expect(row).toHaveTextContent('Buys SPY on a fixed schedule')
    expect(row).toHaveTextContent('−$52.12')
    expect(within(row).getByRole('link', { name: /SPY Accumulator/ })).toHaveAttribute('href', '/bots/bot_1')
    // Same row and control as Home.
    expect(within(row).getByRole('button', { name: 'Pause SPY Accumulator' })).toBeInTheDocument()
  })

  it('still lists featured bots when results fail to load', async () => {
    mockApi({ platformRows: new Error('HTTP 500') })
    renderPage()
    expect(await screen.findAllByTestId('featured-bot')).toHaveLength(2)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
