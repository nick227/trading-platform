import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { activeTradeSymbols, sortLiveTickers } from '../live.js'
import { LiveView } from '../LiveView.jsx'
import { resetSessionCache } from '../../api/profileClient.js'
import { setDisplayZone } from '../../../../server/src/v2/displayTime.js'
import App from '../../App.jsx'

const USER = { id: 'u1', email: 'owner@example.test', fullName: 'Owner' }

function makeDay(overrides = {}) {
  return {
    session: '2026-12-21',
    today: '2026-12-21',
    previousSession: '2026-12-18',
    now: '2026-12-21T15:15:00.000Z',
    marketOpen: true,
    calendar: { openAt: '2026-12-21T14:30:00.000Z', closeAt: '2026-12-21T21:00:00.000Z', earlyClose: false },
    feed: {
      overall: 'LIVE',
      symbols: [
        { symbol: 'SPY', state: 'LIVE', lastPrice: 600.0, ageMs: 200 },
        { symbol: 'QQQ', state: 'LIVE', lastPrice: 515.0, ageMs: 200 },
        { symbol: 'NVDA', state: 'LIVE', lastPrice: 140.5, ageMs: 200 },
        { symbol: 'AAPL', state: 'LIVE', lastPrice: 229.0, ageMs: 200 },
      ],
    },
    plan: { published: false, predictions: [] },
    events: [],
    risk: {
      riskPerTradeCents: 10_000,
      dailyLossLimitCents: 25_000,
      maxTradesPerDay: 3,
      maxConsecutiveLosses: 2,
      autoFlattenAtCt: '14:55',
      realizedPnlCents: 0,
      lossBudgetLeftCents: 25_000,
      tradesTaken: 0,
      tradesLeft: 3,
      consecutiveLosses: 0,
      locked: false,
      lockReason: null,
    },
    ...overrides,
  }
}

function mockFetchFor(day) {
  globalThis.fetch = vi.fn(async (input) => {
    const url = new URL(String(input), 'http://localhost')
    const json = (body) => ({ ok: true, status: 200, statusText: '', json: async () => body })
    if (url.pathname === '/api/auth/me') return json(USER)
    if (url.pathname === '/api/v2/day') return json({ data: day })
    if (url.pathname === '/api/v2/month') return json({ data: { month: '2026-12', today: '2026-12-21', days: [] } })
    if (url.pathname === '/api/v2/chart') return json({ data: { symbol: url.searchParams.get('symbol'), calendar: day.calendar, bars: [], prior: [], levels: {} } })
    if (url.pathname === '/api/v2/alerts') return json({ data: { alerts: [], now: day.now } })
    if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled: false, spentCents: 0, budgetCents: 2500 } })
    if (url.pathname === '/api/v2/settings') return json({ data: { preferences: { displayTimezone: 'America/Chicago', soundEnabled: false, browserNotifications: false } } })
    return json({ data: {} })
  })
}

describe('live active-ticker helpers', () => {
  it('orders active trade symbols by in_trade → watching → planned and floats them in ticker tabs', () => {
    const day = makeDay({
      events: [
        { id: 'e1', symbol: 'QQQ', kind: 'trade', state: 'planned', current: {} },
        { id: 'e2', symbol: 'NVDA', kind: 'trade', state: 'watching', current: {} },
        { id: 'e3', symbol: 'AAPL', kind: 'trade', state: 'in_trade', current: {} },
        { id: 'e4', symbol: 'SPY', kind: 'trade', state: 'done', current: {} },
      ],
    })
    expect(activeTradeSymbols(day).map((x) => [x.symbol, x.state])).toEqual([
      ['AAPL', 'in_trade'],
      ['NVDA', 'watching'],
      ['QQQ', 'planned'],
    ])
    expect(sortLiveTickers(day.feed.symbols, day).map((s) => s.symbol)).toEqual(['AAPL', 'NVDA', 'QQQ', 'SPY'])
  })
})

describe('LiveView plan strip, sorted tabs, and direct actions', () => {
  beforeEach(() => {
    setDisplayZone('America/Chicago')
    mockFetchFor(makeDay())
  })
  afterEach(() => vi.restoreAllMocks())

  it('shows active state badges sorted first and Start watching (btn go) + proximity for planned trades', () => {
    const ev = {
      id: 'e-nvda',
      symbol: 'NVDA',
      kind: 'trade',
      state: 'planned',
      current: { entryPrice: '141.00', stopPrice: '139.00', goalPrice: '145.00', sizedQty: 50, windowStartAt: '2026-12-21T15:30:00.000Z', windowEndAt: '2026-12-21T17:00:00.000Z' },
    }
    const actions = { setState: vi.fn(async () => {}) }
    const day = makeDay({ events: [ev] })
    render(<LiveView day={day} ticker="NVDA" onTicker={() => {}} selected={{ id: 'event:e-nvda', kind: 'planned', symbol: 'NVDA' }} actions={actions} />)
    const tabs = within(screen.getByRole('tablist', { name: 'Ticker' })).getAllByRole('tab')
    expect(tabs[0]).toHaveTextContent('NVDA')
    expect(tabs[0]).toHaveTextContent('Scheduled')

    const strip = screen.getByRole('region', { name: 'Active trade plan' })
    expect(strip).toHaveTextContent('Buy above $141.00')
    expect(strip).toHaveTextContent('$0.50 away')
    const btn = within(strip).getByRole('button', { name: 'Watch' })
    expect(btn).toHaveClass('go')
    fireEvent.click(btn)
    expect(actions.setState).toHaveBeenCalledWith('e-nvda', 'watching')
  })

  it('shows Record buy + Pause for armed trades and unrealized P&L + Record exit for open trades', async () => {
    const watchEv = {
      id: 'e-w',
      symbol: 'NVDA',
      kind: 'trade',
      state: 'watching',
      current: { entryPrice: '140.00', stopPrice: '138.00', goalPrice: '144.00', sizedQty: 50, windowStartAt: '2026-12-21T15:30:00.000Z', windowEndAt: '2026-12-21T17:00:00.000Z' },
    }
    const onFocusTrade = vi.fn()
    const actions = { setState: vi.fn(async () => {}) }
    const { rerender } = render(<LiveView day={makeDay({ events: [watchEv] })} ticker="NVDA" onTicker={() => {}} selected={{ id: 'event:e-w', kind: 'watching', symbol: 'NVDA' }} actions={actions} onFocusTrade={onFocusTrade} />)
    let strip = screen.getByRole('region', { name: 'Active trade plan' })
    expect(strip).toHaveTextContent('Watching')
    expect(strip).toHaveTextContent('At/above entry')
    fireEvent.click(within(strip).getByRole('button', { name: 'I bought' }))
    expect(onFocusTrade).toHaveBeenCalledWith(watchEv)
    fireEvent.click(within(strip).getByRole('button', { name: 'Pause' }))
    await waitFor(() => expect(actions.setState).toHaveBeenCalledWith('e-w', 'planned'))
    await waitFor(() => expect(within(strip).getByRole('button', { name: 'Pause' })).toBeEnabled())

    const openEv = {
      ...watchEv,
      state: 'in_trade',
      fills: [{ side: 'buy', price: 140.0, qty: 50, filledAt: '2026-12-21T15:10:00.000Z' }],
    }
    rerender(<LiveView day={makeDay({ events: [openEv] })} ticker="NVDA" onTicker={() => {}} selected={{ id: 'event:e-w', kind: 'in_trade', symbol: 'NVDA' }} actions={actions} onFocusTrade={onFocusTrade} />)
    strip = screen.getByRole('region', { name: 'Active trade plan' })
    expect(strip).toHaveTextContent('In trade')
    expect(strip).toHaveTextContent('+$25')
    fireEvent.click(within(strip).getByRole('button', { name: 'I sold' }))
    expect(onFocusTrade).toHaveBeenCalledWith(openEv)
  })

  it('shows active-trade jump pills and + Schedule CTA on an unscheduled ticker', () => {
    const onTicker = vi.fn()
    const onScheduleTicker = vi.fn()
    const onGoSchedule = vi.fn()
    const day = makeDay({ events: [{ id: 'e1', symbol: 'NVDA', kind: 'trade', state: 'watching', current: {} }] })
    render(<LiveView day={day} ticker="SPY" onTicker={onTicker} selected={null} actions={{}} onScheduleTicker={onScheduleTicker} onGoSchedule={onGoSchedule} />)
    expect(screen.getByText('Nothing on your schedule for SPY yet.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'NVDA · Watching' }))
    expect(onTicker).toHaveBeenCalledWith('NVDA')
    fireEvent.click(screen.getByRole('button', { name: '+ Your own SPY trade' }))
    expect(onScheduleTicker).toHaveBeenCalledWith('SPY')
    fireEvent.click(screen.getByRole('button', { name: 'Open Schedule →' }))
    expect(onGoSchedule).toHaveBeenCalledTimes(1)
  })
})

describe('CalendarApp Live smart default ticker', () => {
  beforeEach(() => {
    resetSessionCache()
    setDisplayZone('America/Chicago')
    window.history.replaceState(null, '', '/live')
  })
  afterEach(() => {
    resetSessionCache()
    vi.restoreAllMocks()
  })

  it('auto-selects the highest-priority scheduled trade ticker when opening /live without a ticker param', async () => {
    const day = makeDay({
      events: [{
        id: 'e-nvda',
        symbol: 'NVDA',
        kind: 'trade',
        state: 'watching',
        current: { entryPrice: '140.00', stopPrice: '138.00', goalPrice: '144.00', sizedQty: 50, windowStartAt: '2026-12-21T15:30:00.000Z', windowEndAt: '2026-12-21T17:00:00.000Z' },
      }],
    })
    mockFetchFor(day)
    render(<App />)
    const live = await screen.findByRole('region', { name: 'Live' })
    await waitFor(() => expect(within(live).getByRole('heading', { name: 'NVDA' })).toBeInTheDocument())
    expect(await within(live).findByRole('region', { name: 'Active trade plan' })).toHaveTextContent('Watching')
  })
})
