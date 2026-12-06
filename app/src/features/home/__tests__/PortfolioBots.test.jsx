import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { get, getPage } from '../../../api/client'
import PortfolioPage from '../PortfolioPage'
import LegacyBotsRedirect from '../../../app/LegacyBotsRedirect'
import PlatformResults from '../../strategies/PlatformResults'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const catalog = { ruleBased: [{ id: 'tmpl_dca', name: 'DCA Accumulator', botType: 'rule_based', config: {}, rules: [{ type: 'cooldown', config: { windowMs: 86_400_000 } }] }], strategyBased: [] }
const spyBot = { id: 'bot_1', name: 'SPY Accumulator', enabled: true, templateId: 'tmpl_dca', rules: [{ type: 'cooldown', config: { windowMs: 86_400_000 } }], config: { direction: 'buy', tickers: ['SPY'], allocatedAmount: 5000 }, performance: { realizedPnl: 0, unrealizedPnl: -52.12, totalPnl: -52.12 } }

function mockApi({ bots = [], platform = [] } = {}) {
  get.mockImplementation(async (path) => {
    if (path === '/account/valuation') throw new Error('HTTP 503')
    if (path === '/risk/kill-switch') return { active: false }
    if (path === '/bots/catalog') return catalog
    if (path === '/bots') return bots
    if (path === '/strategies/platform') { if (platform instanceof Error) throw platform; return platform }
    if (path === '/executions') return []
    if (/^\/bots\/[^/]+\/events$/.test(path)) return []
    throw new Error(`unexpected GET ${path}`)
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  getPage.mockResolvedValue({ data: [] })
})

describe('Portfolio is the paper account', () => {
  it('leaves bot and list management off the page', async () => {
    mockApi({ bots: [spyBot] })
    render(<MemoryRouter><PortfolioPage /></MemoryRouter>)
    expect(await screen.findByTestId('balance-equity')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Add program' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /My Programs/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'New list' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Manage' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Schedule' })).not.toBeInTheDocument()
    // Nothing synced: no empty Synced section.
    expect(screen.queryByRole('heading', { name: 'Synced' })).not.toBeInTheDocument()
  })

  it('records a fill once, in Transactions, not again in activity', async () => {
    mockApi()
    getPage.mockResolvedValue({ data: [{
      id: 'exe_spy', ticker: 'SPY', direction: 'buy', status: 'filled',
      quantity: 0.0796, filledQuantity: 0.0796, filledPrice: 703.33, price: 703.33,
      filledAt: '2026-11-25T21:30:00.000Z'
    }] })
    render(<MemoryRouter><PortfolioPage /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Transactions' })).toBeInTheDocument()
    expect(document.getElementById('transactions')).toHaveTextContent('SPY')
    expect(screen.queryByRole('heading', { name: 'Recent activity' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'All' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Trades' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Decisions' })).not.toBeInTheDocument()
  })

  it('lists an order being checked with the waiting orders instead of dropping it', async () => {
    mockApi()
    getPage.mockResolvedValue({ data: [{
      id: 'exe_qqq', ticker: 'QQQ', direction: 'buy', status: 'needs_reconciliation',
      quantity: 2, price: 500, createdAt: '2026-11-25T21:30:00.000Z'
    }] })
    render(<MemoryRouter><PortfolioPage /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Waiting orders' })).toBeInTheDocument()
    expect(document.getElementById('pending')).toHaveTextContent('QQQ')
  })

  it('shows no empty sections when nothing has been recorded', async () => {
    mockApi()
    render(<MemoryRouter><PortfolioPage /></MemoryRouter>)
    expect(await screen.findByTestId('balance-equity')).toBeInTheDocument()
    for (const name of ['Holdings', 'Waiting orders', 'Recent activity', 'Transactions', 'Synced']) {
      expect(screen.queryByRole('heading', { name })).not.toBeInTheDocument()
    }
  })

  it('communicates meaningful non-trade Sync status and evaluations on Portfolio when no fills exist', async () => {
    get.mockImplementation(async (path) => {
      if (path === '/account/valuation') return { source: 'simulated', simulated: true, environment: 'internal_sim', startingCash: 10000, cash: 10000, availableCash: 10000, equity: 10000, fillCount: 0, positions: [] }
      if (path === '/portfolios') return []
      if (path === '/community/syncs') {
        return {
          syncs: [
            {
              handle: 'julian',
              displayName: 'Julian',
              broadcasting: true,
              simulationStatus: 'waiting_for_source',
              sourceBotEnabled: true,
              pendingOrders: 0,
              latestEvaluation: { session: '2026-12-02', outcome: 'hold', reasonCode: 'hold_no_signal', humanSummary: 'Reviewed 10 symbols; no qualifying entry.', evaluatedAt: '2026-12-02T21:30:00Z' },
              syncedSince: '2026-11-30T09:03:56Z',
            },
            {
              handle: 'maya',
              displayName: 'Maya',
              broadcasting: false,
              simulationStatus: 'not_broadcasting',
              sourceBotEnabled: false,
              pendingOrders: 0,
              syncedSince: '2026-11-30T11:20:24Z',
            },
          ],
        }
      }
      if (path === '/community/saved-buy-lists') return { buyLists: [] }
      if (path === '/bots') return []
      if (path === '/risk/kill-switch') return { active: false }
      throw new Error(`unexpected GET ${path}`)
    })
    render(<MemoryRouter><PortfolioPage /></MemoryRouter>)
    expect(await screen.findByTestId('portfolio-all-cash')).toHaveTextContent('All cash — no trades yet.')
    expect(screen.getByText('Not broadcasting')).toBeInTheDocument()
    expect(screen.getByText('Broadcasting paused on this profile.')).toBeInTheDocument()
    expect(screen.getByText('Waiting for activity')).toBeInTheDocument()
    expect(screen.getByText('Dec 2: Reviewed 10 symbols; no qualifying entry.')).toBeInTheDocument()
    expect(screen.getByText(/Julian, Dec 2: Reviewed 10 symbols; no qualifying entry\./)).toBeInTheDocument()
    expect(screen.getByText(/Maya stopped broadcasting; your sync is paused/)).toBeInTheDocument()
    // Each synced profile is one row with its own Unsync button.
    expect(screen.getAllByRole('button', { name: 'Unsync' })).toHaveLength(2)
  })
})

function Where() {
  const l = useLocation()
  return <p data-testid="where">{l.pathname}{l.search}{l.hash}</p>
}
const landAt = (path) => {
  render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/bots" element={<LegacyBotsRedirect />} /><Route path="*" element={<Where />} /></Routes></MemoryRouter>)
  const where = screen.getByTestId('where').textContent
  cleanup()
  return where
}

describe('old /bots links', () => {
  it('send programs to the profile and strategies to the strategy list', () => {
    expect(landAt('/bots')).toBe('/profile/bots')
    expect(landAt('/bots#activity')).toBe('/portfolio#activity')
    expect(landAt('/bots?featured=tmpl_dca')).toBe('/strategies/tmpl_dca')
    expect(landAt('/bots?template=tmpl_dca&ticker=nvda')).toBe('/strategies/tmpl_dca?symbol=NVDA')
    expect(landAt('/bots?symbol=NVDA')).toBe('/strategies?symbol=NVDA')
  })
})

describe('strategy page: site-wide simulated results', () => {
  const results = { bots: 1, runningBots: 1, users: 1, fills: 2, closedTrades: 0, wins: 0, winRate: null, realizedPnl: 0, unrealizedPnl: -52.12, totalPnl: -52.12, capitalInUse: 1431.74, symbols: ['SPY'], firstSession: '2026-11-19', lastSession: '2026-11-19', fillSource: 'simulator', pricesAsOf: '2026-11-20' }
  const research = { model: 'trend_momentum_v1', horizon: '5d', observedAt: '2026-11-19T00:00:00Z', mode: 'historical_replay', edgeOverBaseline: false, genuineOutOfSample: false, verified: true, holdout: { hitRate: 0.487, baselineRate: 0.503, samples: 1260, start: '2026-05-15', end: '2026-11-12' } }

  it('labels a small sample as too early to judge', async () => {
    mockApi({ platform: [{ id: 'tmpl_dca', results, research: null }] })
    render(<PlatformResults templateId="tmpl_dca" />)
    expect(await screen.findByTestId('platform-results')).toHaveTextContent('Too early to judge. 2 simulated fills from 1 bot on Nov 19, 0 closed trades (−$52.12 at the Nov 20 close). At least 5 closed trades across 5 sessions required.')
  })

  it('shows research as historical replay and never as a recommendation', async () => {
    mockApi({ platform: [{ id: 'tmpl_research', results: { ...results, fills: 0, runningBots: 0 }, research }] })
    render(<PlatformResults templateId="tmpl_research" />)
    const r = await screen.findByTestId('platform-research')
    expect(r).toHaveTextContent('Correct predictions in a later test 48.7% vs 50.3% always-predict-up comparison (−1.6 pts)')
    expect(r).toHaveTextContent('Did not beat baseline')
    expect(r).toHaveTextContent('Historical replay research, separate from the results above.')
    expect(r).toHaveTextContent('Research is an input you can test, not a recommendation.')
  })

  it('says results are unavailable when the request fails', async () => {
    mockApi({ platform: new Error('HTTP 500') })
    render(<PlatformResults templateId="tmpl_dca" />)
    expect(await screen.findByText('Results are unavailable right now.')).toBeInTheDocument()
  })
})
