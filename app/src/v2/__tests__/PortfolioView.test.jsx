import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { PortfolioView } from '../PortfolioView.jsx'

function mockRoutes(map) {
  globalThis.fetch = vi.fn(async (input) => {
    const url = new URL(String(input), 'http://localhost')
    const key = `${url.pathname}${url.search}`
    const hit = map[key] ?? map[url.pathname]
    if (!hit) return { ok: false, status: 404, statusText: '', json: async () => ({ error: 'not found' }) }
    return { ok: true, status: 200, statusText: '', json: async () => ({ data: hit }) }
  })
}

beforeEach(() => { vi.restoreAllMocks() })
afterEach(() => { vi.restoreAllMocks() })

describe('PortfolioView', () => {
  it('renders connected account balances, sync freshness, and confirmed/self-logged open positions', async () => {
    mockRoutes({
      '/api/v2/portfolio': {
        now: '2026-12-22T15:05:00.000Z',
        brokerConnected: true,
        environment: 'all',
        availableEnvironments: ['paper', 'unspecified'],
        countsByVerification: { all: 3, confirmed: 2, partially_confirmed: 0, self_logged: 1 },
        account: {
          provider: 'alpaca',
          environment: 'paper',
          syncHealth: 'ok',
          lastSyncedAt: '2026-12-22T15:03:00.000Z',
          equity: 28450,
          cash: 12200,
          buyingPower: 40000,
        },
        summary: { openPositions: 3, pricedPositions: 3, openPnlCents: 42500, mixedLiveAndPaper: false },
        positions: [
          { id: 'bp:1', symbol: 'AAPL', qty: 20, side: 'long', avgEntryPrice: 245, unrealizedPnlCents: 18000, verification: 'confirmed', environment: 'paper', eventId: 'e1', session: '2026-12-22' },
          { id: 'bp:2', symbol: 'NVDA', qty: 30, side: 'long', avgEntryPrice: 152, unrealizedPnlCents: 31500, verification: 'confirmed', environment: 'paper', eventId: null, session: null },
          { id: 'event:e3', symbol: 'AMD', qty: 10, side: 'long', avgEntryPrice: 185, unrealizedPnlCents: -7000, verification: 'self_logged', environment: 'unspecified', eventId: 'e3', session: '2026-12-22' },
        ],
      },
    })

    const onSelectTrade = vi.fn()
    const onSelectPosition = vi.fn()
    render(
      <MemoryRouter>
        <PortfolioView onSelectTrade={onSelectTrade} onSelectPosition={onSelectPosition} />
      </MemoryRouter>,
    )

    expect(await screen.findByText('$28,450.00')).toBeInTheDocument()
    expect(screen.getByText('$12,200.00')).toBeInTheDocument()
    expect(screen.getByText('+$425')).toBeInTheDocument()
    expect(screen.getByText(/Connected to your Alpaca practice account\. Balances and positions were last updated 2 minutes ago\./)).toBeInTheDocument()
    expect(screen.getAllByText('Confirmed').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('Self-logged').length).toBeGreaterThanOrEqual(1)
    expect(within(screen.getByRole('table')).queryByText('Practice')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'AMD' }))
    expect(onSelectTrade).toHaveBeenCalledWith({ id: 'e3', session: '2026-12-22', symbol: 'AMD', kind: 'position' })

    // Clicking an eventless broker position opens its read-only position panel
    fireEvent.click(screen.getByRole('button', { name: 'NVDA' }))
    expect(onSelectPosition).toHaveBeenCalledWith(expect.objectContaining({ id: 'bp:2', symbol: 'NVDA', eventId: null }))
  })

  it('omits unavailable account balances for disconnected accounts instead of displaying zeros', async () => {
    mockRoutes({
      '/api/v2/portfolio': {
        brokerConnected: false,
        environment: 'all',
        availableEnvironments: ['unspecified'],
        countsByVerification: { all: 1, confirmed: 0, partially_confirmed: 0, self_logged: 1 },
        account: null,
        summary: { openPositions: 1, pricedPositions: 1, openPnlCents: -7000, mixedLiveAndPaper: false },
        positions: [
          { id: 'event:e3', symbol: 'AMD', qty: 10, side: 'long', avgEntryPrice: 185, unrealizedPnlCents: -7000, verification: 'self_logged', environment: 'unspecified', eventId: 'e3', session: '2026-12-22' },
        ],
      },
    })

    render(
      <MemoryRouter>
        <PortfolioView />
      </MemoryRouter>,
    )

    expect(await screen.findByText('AMD')).toBeInTheDocument()
    expect(screen.queryByText('Account value')).toBeNull()
    expect(screen.queryByText('Available cash')).toBeNull()
    expect(screen.getByText(/Connect a brokerage account/)).toBeInTheDocument()
  })

  it('shows stale/error sync banners honestly', async () => {
    mockRoutes({
      '/api/v2/portfolio': {
        now: '2026-12-22T16:00:00.000Z',
        brokerConnected: true,
        availableEnvironments: ['paper'],
        account: {
          provider: 'alpaca',
          environment: 'paper',
          syncHealth: 'error',
          lastError: 'HTTP 401',
          lastSyncedAt: '2026-12-22T15:00:00.000Z',
          equity: 20000,
          cash: 5000,
        },
        summary: { openPositions: 0, pricedPositions: 0, openPnlCents: null, mixedLiveAndPaper: false },
        positions: [],
      },
    })

    render(
      <MemoryRouter>
        <PortfolioView />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(/We could not update your Alpaca practice account right now\. It was last updated 1 hour ago\./)
  })

  it('switches to Trade History, filters by verification independently, and selects a trade for review', async () => {
    const historyAll = {
      availableEnvironments: ['paper', 'unspecified'],
      symbols: ['AAPL', 'TSLA'],
      countsByVerification: { all: 2, confirmed: 1, partially_confirmed: 0, self_logged: 1 },
      summary: { closedTrades: 2, wins: 1, losses: 1, realizedPnlCents: 15500, winRatePct: 50, mixedLiveAndPaper: false },
      pagination: { page: 1, pageSize: 25, total: 2, totalPages: 1 },
      items: [
        { id: 't1', session: '2026-12-22', symbol: 'AAPL', qty: 20, pnlCents: 24000, verification: 'confirmed', environment: 'paper' },
        { id: 't2', session: '2026-12-21', symbol: 'TSLA', qty: 10, pnlCents: -8500, verification: 'self_logged', environment: 'unspecified' },
      ],
    }
    const historyConfirmed = {
      ...historyAll,
      summary: { closedTrades: 1, wins: 1, losses: 0, realizedPnlCents: 24000, winRatePct: 100, mixedLiveAndPaper: false },
      items: [historyAll.items[0]],
    }
    mockRoutes({
      '/api/v2/portfolio': { brokerConnected: false, availableEnvironments: [], account: null, summary: { openPositions: 0, pricedPositions: 0, openPnlCents: null, mixedLiveAndPaper: false }, positions: [] },
      '/api/v2/trades?verification=all&page=1&pageSize=25': historyAll,
      '/api/v2/trades?verification=confirmed&page=1&pageSize=25': historyConfirmed,
    })

    const onSelectTrade = vi.fn()
    render(
      <MemoryRouter>
        <PortfolioView onSelectTrade={onSelectTrade} />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('tab', { name: 'Trade History' }))
    expect(await screen.findByText('+$155')).toBeInTheDocument()
    expect(screen.getByText('50%')).toBeInTheDocument()
    expect(screen.getByText(/Showing completed trades from your practice account/)).toBeInTheDocument()
    const table = screen.getByRole('table')
    expect(within(table).queryByText('Practice')).toBeNull()
    expect(within(table).getByRole('button', { name: 'AAPL' })).toBeInTheDocument()
    expect(within(table).getByRole('button', { name: 'TSLA' })).toBeInTheDocument()

    const filterGroup = screen.getByRole('group', { name: 'Filter by verification' })
    fireEvent.click(within(filterGroup).getByRole('button', { name: 'Confirmed' }))
    await waitFor(() => expect(within(screen.getByRole('table')).queryByRole('button', { name: 'TSLA' })).toBeNull())
    expect(screen.getByText('100%')).toBeInTheDocument()

    fireEvent.click(within(screen.getByRole('table')).getByRole('button', { name: 'AAPL' }))
    expect(onSelectTrade).toHaveBeenCalledWith({ id: 't1', session: '2026-12-22', symbol: 'AAPL', kind: 'closed' })
  })

  it('keeps account type switcher strictly to Real money/Practice/Not set (never Self-logged)', async () => {
    mockRoutes({
      '/api/v2/portfolio': {
        brokerConnected: true,
        availableEnvironments: ['live', 'paper', 'unspecified'],
        account: null,
        summary: { openPositions: 2, pricedPositions: 2, openPnlCents: null, mixedLiveAndPaper: true },
        positions: [],
      },
      '/api/v2/portfolio?environment=live': {
        now: '2026-12-22T15:05:00.000Z',
        brokerConnected: true,
        availableEnvironments: ['live', 'paper', 'unspecified'],
        accounts: [
          { provider: 'alpaca', environment: 'live', accountLabel: 'Live ••1111' },
          { provider: 'schwab', environment: 'live', accountLabel: 'Margin ••2222' },
        ],
        account: { provider: 'alpaca', environment: 'live', syncHealth: 'ok', lastSyncedAt: '2026-12-22T15:04:00.000Z', equity: 50000, cash: 20000 },
        summary: { openPositions: 1, pricedPositions: 1, openPnlCents: 10000, mixedLiveAndPaper: false },
        positions: [{ id: 'bp:l1', symbol: 'AAPL', qty: 10, side: 'long', avgEntryPrice: 200, unrealizedPnlCents: 10000, verification: 'confirmed', environment: 'live', provider: 'alpaca', accountLabel: 'Live ••1111', eventId: null }],
      },
    })

    render(
      <MemoryRouter>
        <PortfolioView />
      </MemoryRouter>,
    )

    await waitFor(() => {
      const envGroup = screen.getByRole('group', { name: 'Account type' })
      expect(within(envGroup).getByRole('button', { name: 'Real money' })).toHaveAttribute('aria-pressed', 'true')
      expect(within(envGroup).getByRole('button', { name: 'Practice' })).toBeInTheDocument()
      expect(within(envGroup).getByRole('button', { name: 'Not set' })).toBeInTheDocument()
      expect(within(envGroup).queryByRole('button', { name: 'Self-logged' })).toBeNull()
    })
    expect(await screen.findByText('$50,000.00')).toBeInTheDocument()
    expect(screen.getByText('Alpaca Live ••1111')).toBeInTheDocument()
  })
})
