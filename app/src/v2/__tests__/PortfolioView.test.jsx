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
  it('renders connected account balances, sync freshness, exact P&L, and confirmed/self-logged open positions', async () => {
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
      '/api/v2/portfolio?verification=self_logged': {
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
        },
        summary: { openPositions: 1, pricedPositions: 1, openPnlCents: -7000, mixedLiveAndPaper: false },
        positions: [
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
    expect(screen.getByText('+$425.00')).toBeInTheDocument()
    expect(screen.getByText(/Connected to your Alpaca paper practice account\. Balances and positions were last updated 2 minutes ago\./)).toBeInTheDocument()
    expect(screen.getAllByText('Confirmed').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('Recorded by you').length).toBeGreaterThanOrEqual(1)
    expect(within(screen.getByRole('table')).queryByText('Paper practice')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'AMD' }))
    expect(onSelectTrade).toHaveBeenCalledWith({ id: 'e3', session: '2026-12-22', symbol: 'AMD', kind: 'position' })

    // Clicking an eventless broker position opens its read-only position panel
    fireEvent.click(screen.getByRole('button', { name: 'NVDA' }))
    expect(onSelectPosition).toHaveBeenCalledWith(expect.objectContaining({ id: 'bp:2', symbol: 'NVDA', eventId: null }))

    // Filtering to Recorded by you hides brokerage-only Account value and Available cash cards
    const verifyGroup = screen.getByRole('group', { name: 'Filter positions by verification' })
    fireEvent.click(within(verifyGroup).getByRole('button', { name: 'Recorded by you' }))
    await waitFor(() => expect(screen.queryByText('Account value')).toBeNull())
    expect(screen.queryByText('Available cash')).toBeNull()
    expect(screen.getByText('−$70.00')).toBeInTheDocument()
  })

  it('omits unavailable account balances for disconnected accounts and provides a Schedule link when empty', async () => {
    mockRoutes({
      '/api/v2/portfolio': {
        brokerConnected: false,
        environment: 'all',
        availableEnvironments: ['unspecified'],
        countsByVerification: { all: 0, confirmed: 0, partially_confirmed: 0, self_logged: 0 },
        account: null,
        summary: { openPositions: 0, pricedPositions: 0, openPnlCents: null, mixedLiveAndPaper: false },
        positions: [],
      },
    })

    render(
      <MemoryRouter>
        <PortfolioView />
      </MemoryRouter>,
    )

    expect(await screen.findByText('No open positions.')).toBeInTheDocument()
    expect(screen.queryByText('Account value')).toBeNull()
    expect(screen.queryByText('Available cash')).toBeNull()
    expect(screen.getByRole('link', { name: 'Go to Schedule' })).toHaveAttribute('href', '/schedule')
  })

  it('shows stale/error sync banners and surfaces Update from broker progress and errors', async () => {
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

    let rejectRefresh
    const onBrokerRefresh = vi.fn(() => new Promise((_, rej) => { rejectRefresh = rej }))

    render(
      <MemoryRouter>
        <PortfolioView onBrokerRefresh={onBrokerRefresh} />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(/We could not update your Alpaca paper practice account right now\. It was last updated 1 hour ago\./)

    fireEvent.click(screen.getByRole('button', { name: 'Update from broker' }))
    expect(screen.getByRole('button', { name: 'Updating…' })).toBeDisabled()
    rejectRefresh(new Error('network'))
    expect(await screen.findByText(/We could not refresh your brokerage data right now\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Update from broker' })).toBeEnabled()
  })

  it('switches to Trade History, clears stale selection, shows result count, and updates context copy per filter', async () => {
    const historyAll = {
      availableEnvironments: ['paper', 'unspecified'],
      symbols: ['AAPL', 'TSLA'],
      countsByVerification: { all: 2, confirmed: 1, partially_confirmed: 0, self_logged: 1 },
      summary: { closedTrades: 2, wins: 1, losses: 1, realizedPnlCents: 15500, winRatePct: 50, mixedLiveAndPaper: false, adherence: { rated: 2, followed: 1, followedPnlCents: 24000, brokePnlCents: -8500 } },
      pagination: { page: 1, pageSize: 25, total: 2, totalPages: 1 },
      items: [
        { id: 't1', session: '2026-12-22', symbol: 'AAPL', qty: 20, pnlCents: 24000, verification: 'confirmed', environment: 'paper' },
        { id: 't2', session: '2026-12-21', symbol: 'TSLA', qty: 10, pnlCents: -8500, verification: 'self_logged', environment: 'unspecified' },
      ],
    }
    const historyConfirmed = {
      ...historyAll,
      summary: { closedTrades: 1, wins: 1, losses: 0, realizedPnlCents: 24000, winRatePct: 100, mixedLiveAndPaper: false },
      pagination: { page: 1, pageSize: 25, total: 1, totalPages: 1 },
      items: [historyAll.items[0]],
    }
    mockRoutes({
      '/api/v2/portfolio': { brokerConnected: false, availableEnvironments: [], account: null, summary: { openPositions: 0, pricedPositions: 0, openPnlCents: null, mixedLiveAndPaper: false }, positions: [] },
      '/api/v2/trades?verification=all&page=1&pageSize=25': historyAll,
      '/api/v2/trades?verification=confirmed&page=1&pageSize=25': historyConfirmed,
    })

    const onSelectTrade = vi.fn()
    const onClearSelection = vi.fn()
    render(
      <MemoryRouter initialEntries={['/portfolio']}>
        <PortfolioView onSelectTrade={onSelectTrade} onClearSelection={onClearSelection} />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('tab', { name: 'Trade History' }))
    expect(onClearSelection).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('+$155.00')).toBeInTheDocument()
    expect(screen.getByText('50%')).toBeInTheDocument()
    expect(screen.getByLabelText('Followed the plan')).toHaveTextContent('Followed the plan in 1 of 2 checked-in trades. +$240.00 when followed. −$85.00 when not.')
    expect(screen.getByText('Showing 2 completed trades')).toBeInTheDocument()
    expect(screen.getByText('Showing completed trades from your paper practice account and any trades you recorded yourself.')).toBeInTheDocument()
    const table = screen.getByRole('table')
    expect(within(table).queryByText('Paper practice')).toBeNull()
    expect(within(table).getByRole('button', { name: 'AAPL' })).toBeInTheDocument()
    expect(within(table).getByRole('button', { name: 'TSLA' })).toBeInTheDocument()

    const filterGroup = screen.getByRole('group', { name: 'Filter by verification' })
    fireEvent.click(within(filterGroup).getByRole('button', { name: 'Confirmed' }))
    await waitFor(() => expect(within(screen.getByRole('table')).queryByRole('button', { name: 'TSLA' })).toBeNull())
    expect(screen.getByText('100%')).toBeInTheDocument()
    expect(screen.getByText('Showing 1 completed trade')).toBeInTheDocument()
    expect(screen.getByText('Showing completed trades confirmed by your paper practice account.')).toBeInTheDocument()

    fireEvent.click(within(screen.getByRole('table')).getByRole('button', { name: 'AAPL' }))
    expect(onSelectTrade).toHaveBeenCalledWith({ id: 't1', session: '2026-12-22', symbol: 'AAPL', kind: 'closed' })
  })

  it('keeps account type switcher strictly to Real money/Paper practice/No account (never Recorded by you)', async () => {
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
      expect(within(envGroup).getByRole('button', { name: 'Paper practice' })).toBeInTheDocument()
      expect(within(envGroup).getByRole('button', { name: 'No account' })).toBeInTheDocument()
      expect(within(envGroup).queryByRole('button', { name: 'Recorded by you' })).toBeNull()
    })
    expect(await screen.findByText('$50,000.00')).toBeInTheDocument()
    expect(screen.getByText('Alpaca Live ••1111')).toBeInTheDocument()
  })

  it('with no completed trades at all, Trade History shows one line and no filters', async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, statusText: '', json: async () => ({ data: {
      availableEnvironments: ['unspecified'], symbols: [],
      countsByVerification: { all: 0, confirmed: 0, partially_confirmed: 0, self_logged: 0 },
      summary: { closedTrades: 0, wins: 0, losses: 0, realizedPnlCents: 0, winRatePct: null, mixedLiveAndPaper: false },
      pagination: { page: 1, pageSize: 25, total: 0, totalPages: 0 }, items: [],
    } }) }))
    render(
      <MemoryRouter initialEntries={['/portfolio?tab=history']}>
        <PortfolioView />
      </MemoryRouter>,
    )
    expect(await screen.findByText('No completed trades yet.')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Filter by verification' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Filter by date range' })).toBeNull()
  })

  it('filters Trade History by date presets and custom date range with validation', async () => {
    const today = new Date().toISOString().slice(0, 10)
    const sevenDaysFrom = new Date(Date.parse(`${today}T12:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10)
    const makeResp = (items, realizedPnlCents) => ({
      availableEnvironments: ['paper'],
      symbols: ['AAPL', 'MSFT'],
      countsByVerification: { all: items.length, confirmed: items.length, partially_confirmed: 0, self_logged: 0 },
      summary: { closedTrades: items.length, wins: items.length, losses: 0, realizedPnlCents, winRatePct: items.length ? 100 : null, mixedLiveAndPaper: false },
      pagination: { page: 1, pageSize: 25, total: items.length, totalPages: 1 },
      items,
    })
    const allItems = [
      { id: 't1', session: today, symbol: 'AAPL', qty: 10, pnlCents: 12000, verification: 'confirmed', environment: 'paper' },
      { id: 't2', session: '2026-11-01', symbol: 'MSFT', qty: 5, pnlCents: 8000, verification: 'confirmed', environment: 'paper' },
    ]
    const calls = []
    globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input), 'http://localhost')
      const key = `${url.pathname}${url.search}`
      calls.push(key)
      if (url.searchParams.get('from') === sevenDaysFrom && url.searchParams.get('to') === today) {
        return { ok: true, status: 200, statusText: '', json: async () => ({ data: makeResp([allItems[0]], 12000) }) }
      }
      if (url.searchParams.get('from') === '2026-11-01' && url.searchParams.get('to') === '2026-11-30') {
        return { ok: true, status: 200, statusText: '', json: async () => ({ data: makeResp([allItems[1]], 8000) }) }
      }
      return { ok: true, status: 200, statusText: '', json: async () => ({ data: makeResp(allItems, 20000) }) }
    })

    const onClearSelection = vi.fn()
    render(
      <MemoryRouter initialEntries={['/portfolio?tab=history']}>
        <PortfolioView onClearSelection={onClearSelection} />
      </MemoryRouter>,
    )

    expect(await screen.findByText('+$200.00')).toBeInTheDocument()
    const select = screen.getByLabelText('Filter by date range')

    fireEvent.change(select, { target: { value: '7d' } })
    expect(onClearSelection).toHaveBeenCalled()
    expect(await screen.findByText('+$120.00')).toBeInTheDocument()
    expect(calls.some((u) => u.includes(`from=${sevenDaysFrom}`) && u.includes(`to=${today}`))).toBe(true)

    fireEvent.change(screen.getByLabelText('Filter by date range'), { target: { value: 'custom' } })
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-11-01' } })
    fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2026-11-30' } })
    expect(await screen.findByText('+$80.00')).toBeInTheDocument()
    expect(calls.some((u) => u.includes('from=2026-11-01') && u.includes('to=2026-11-30'))).toBe(true)

    const countBeforeInvalid = calls.length
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-12-05' } })
    expect(await screen.findByRole('alert')).toHaveTextContent('Start date must be on or before the end date.')
    expect(calls.length).toBe(countBeforeInvalid)

    fireEvent.click(screen.getByRole('button', { name: 'Clear dates' }))
    expect(await screen.findByText('+$200.00')).toBeInTheDocument()
    expect(screen.getByLabelText('From date')).toHaveValue('')
    expect(screen.getByLabelText('To date')).toHaveValue('')
  })
})
