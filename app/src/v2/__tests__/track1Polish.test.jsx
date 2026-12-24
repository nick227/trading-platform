import { setDisplayZone } from '../../../../server/src/v2/displayTime.js'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { resetSessionCache } from '../../api/profileClient.js'
import { adaptWorkerAlert } from '../utils/deskNotifications.js'
import App from '../../App.jsx'

const USER = { id: 'u1', email: 'owner@example.test', fullName: 'Owner' }
const SYMBOLS = ['SPY', 'NVDA']

function dayPayload(session = '2026-12-21', overrides = {}) {
  return {
    session,
    today: '2026-12-21',
    previousSession: '2026-12-18',
    now: '2026-12-21T15:15:00.000Z',
    marketOpen: true,
    calendar: { openAt: `${session}T14:30:00.000Z`, closeAt: `${session}T21:00:00.000Z`, earlyClose: false },
    feed: {
      overall: 'LIVE',
      symbols: SYMBOLS.map((symbol) => ({ symbol, state: 'LIVE', ageMs: 500, lastPrice: symbol === 'NVDA' ? 140.5 : 600.2, lastObservedAt: '2026-12-21T15:15:00.000Z' })),
    },
    plan: { published: false, predictions: [] },
    events: [],
    unscheduled: [],
    risk: {
      riskPerTradeCents: 10_000,
      dailyLossLimitCents: 25_000,
      maxTradesPerDay: 3,
      maxConsecutiveLosses: 2,
      autoFlattenAtCt: '14:55',
      closeOutMinutesBeforeClose: 5,
      realizedPnlCents: 0,
      lossBudgetLeftCents: 25_000,
      tradesTaken: 0,
      tradesLeft: 3,
      consecutiveLosses: 0,
      locked: false,
      lockReason: null,
      usingDefaults: true,
    },
    ...overrides,
  }
}

function monthPayload(month) {
  const days = Array.from({ length: 31 }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, '0')}`
    const dow = new Date(`${date}T12:00:00Z`).getUTCDay()
    return { date, isSession: dow > 0 && dow < 6, earlyClose: false, isToday: date === '2026-12-21', isPast: date < '2026-12-21', ideas: 0, trades: 0, realizedPnlCents: null, locked: false }
  })
  return { month, today: '2026-12-21', days }
}

function mockApi({ day = {}, routes = {} } = {}) {
  const calls = []
  globalThis.fetch = vi.fn(async (input, init = {}) => {
    const url = new URL(String(input), 'http://localhost')
    const key = `${init.method ?? 'GET'} ${url.pathname}`
    const body = init.body ? JSON.parse(init.body) : null
    calls.push({ key, path: url.pathname, search: url.search, body })
    const route = routes[key]
    if (route) {
      const [resBody, status = 200] = route(body)
      return { ok: status < 400, status, statusText: '', json: async () => resBody }
    }
    const json = (resBody, status = 200) => ({ ok: status < 400, status, statusText: '', json: async () => resBody })
    if (url.pathname === '/api/auth/me') return json(USER)
    if (url.pathname === '/api/v2/day') return json({ data: dayPayload(url.searchParams.get('session') ?? '2026-12-21', day) })
    if (url.pathname === '/api/v2/month') return json({ data: monthPayload(url.searchParams.get('month')) })
    if (url.pathname === '/api/v2/chart') return json({ data: { symbol: url.searchParams.get('symbol'), calendar: { openAt: '2026-12-21T14:30:00Z', closeAt: '2026-12-21T21:00:00Z' }, bars: [], prior: [], levels: {} } })
    if (url.pathname === '/api/v2/alerts') return json({ data: { alerts: [], now: '2026-12-21T15:15:00.000Z' } })
    if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled: false, model: 'gpt-5.4-mini', budgetCents: 2500, spentCents: 0 } })
    if (url.pathname === '/api/v2/settings') return json({ data: { preferences: { displayTimezone: 'America/Chicago', soundEnabled: false, browserNotifications: false } } })
    return json({ data: {} })
  })
  return calls
}

describe('Track 1: actionable entry alert toasts', () => {
  it('adaptWorkerAlert gives trigger alerts binary Log fill / Skip actions and broker handoff hint', () => {
    const triggerToast = adaptWorkerAlert({
      id: 'a1',
      kind: 'trigger',
      symbol: 'SPY',
      eventId: 'e1',
      sentence: 'SPY hit $600.05 — your buy price',
      ticket: 'BUY 100 SPY LIMIT $600.30',
    })
    expect(triggerToast.actions).toEqual([
      { label: 'Log fill', kind: 'log_fill', symbol: 'SPY', eventId: 'e1', primary: true },
      { label: 'Skip this trade', kind: 'skip_trade', symbol: 'SPY', eventId: 'e1', primary: false },
    ])
    expect(triggerToast.hint).toBe('Place the order at your broker, then select Log fill.')
    expect(triggerToast.ticket).toBe('BUY 100 SPY LIMIT $600.30')

    const stopToast = adaptWorkerAlert({ id: 'a2', kind: 'stop', symbol: 'SPY', eventId: 'e1', sentence: 'Stop hit' })
    expect(stopToast.actions).toEqual([
      { label: 'Open SPY', kind: 'open_symbol', symbol: 'SPY', eventId: 'e1', primary: true },
    ])
    expect(stopToast.hint).toBeNull()
  })
})

describe('Track 1: CalendarApp alert actions & full-loop Sample Day', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetSessionCache()
    setDisplayZone('America/Chicago')
    window.history.replaceState(null, '', '/')
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(420)
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-21T15:15:00.000Z') })
  })
  afterEach(() => {
    resetSessionCache()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('routes Log fill from a trigger toast to /live with Your trade focused, and Skip posts skipped state', async () => {
    const watchingEv = {
      id: 'e1',
      symbol: 'SPY',
      kind: 'trade',
      state: 'watching',
      current: { entryPrice: '600', stopPrice: '599', goalPrice: '602', sizedQty: 100, windowStartAt: '2026-12-21T15:00:00Z', windowEndAt: '2026-12-21T17:00:00Z' },
      fills: [],
      alerts: [],
    }
    let alerts = [{
      id: 'a-trig-1',
      eventId: 'e1',
      symbol: 'SPY',
      kind: 'trigger',
      price: 600.05,
      firedAt: '2026-12-21T15:15:00.000Z',
      sentence: 'SPY hit $600.05 — your buy price',
      ticket: 'BUY 100 SPY LIMIT $600.30',
    }]
    const calls = mockApi({
      day: { events: [watchingEv] },
      routes: {
        'GET /api/v2/alerts': () => [{ data: { alerts, now: '2026-12-21T15:16:00.000Z' } }],
        'POST /api/v2/events/e1/state': () => [{ data: { event: { ...watchingEv, state: 'skipped' } } }],
      },
    })
    render(<App />)
    await screen.findByText('SPY hit $600.05 — your buy price')
    expect(screen.getByText('Place the order at your broker, then select Log fill.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy order' })).toBeInTheDocument()

    // Click Log fill -> jumps to /live?ticker=SPY and opens the trade fill form.
    fireEvent.click(screen.getByRole('button', { name: 'Log fill' }))
    await waitFor(() => expect(window.location.pathname).toBe('/live'))
    expect(window.location.search).toContain('ticker=SPY')
    const trade = await screen.findByRole('region', { name: 'Your trade' })
    expect(within(trade).getByRole('textbox', { name: 'Entry price' })).toBeInTheDocument()
    expect(within(trade).getByRole('button', { name: 'Log buy fill' })).toBeInTheDocument()

    // Trigger a second alert and click Skip -> posts state='skipped' and dismisses toast.
    alerts = [{
      id: 'a-trig-2',
      eventId: 'e1',
      symbol: 'SPY',
      kind: 'trigger',
      price: 600.1,
      firedAt: '2026-12-21T15:17:00.000Z',
      sentence: 'SPY crossed $600.10 again',
      ticket: 'BUY 100 SPY LIMIT $600.30',
    }]
    await vi.advanceTimersByTimeAsync(2_100)
    const secondToast = (await screen.findByText('SPY crossed $600.10 again')).closest('[data-toast-id]')
    fireEvent.click(within(secondToast).getByRole('button', { name: 'Skip this trade' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/v2/events/e1/state' && c.body?.state === 'skipped')).toBe(true))
    expect(screen.queryByText('SPY crossed $600.10 again')).toBeNull()
  })

  it('runs a full interactive Sample Day loop (Alert → Live synthetic chart → Log fill → Close → Review) with zero mutations', async () => {
    const calls = mockApi()
    render(<App />)
    const startHere = await screen.findByRole('region', { name: 'Start here' })
    fireEvent.click(within(startHere).getByRole('button', { name: 'Try a sample day' }))

    // Simulated NVDA entry alert toast fires on entry to Sample Day.
    expect(await screen.findByText('NVDA hit $141.75 — your planned entry')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy order' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Skip this trade' })).toBeInTheDocument()

    // Click Log fill -> switches to /live?ticker=NVDA with synthetic candles and ZERO chart/backdrop API calls.
    fireEvent.click(screen.getByRole('button', { name: 'Log fill' }))
    const live = await screen.findByRole('region', { name: 'Live' })
    expect(within(live).getByRole('heading', { name: 'NVDA' })).toBeInTheDocument()
    expect(await within(live).findByRole('img', { name: /NVDA price chart/ })).toBeInTheDocument()
    expect(calls.some((c) => c.path === '/api/v2/chart')).toBe(false)
    expect(calls.some((c) => c.path === '/api/v2/market-context')).toBe(false)

    // Log buy fill on NVDA in-memory -> becomes In trade with zero POSTs.
    const nvdaTrade = await screen.findByRole('region', { name: 'Your trade' })
    fireEvent.click(within(nvdaTrade).getByRole('button', { name: 'Log buy fill' }))
    expect(await screen.findByText(/Holding 36 shares at \$141\.72/)).toBeInTheDocument()

    // Switch to SPY (In trade), log exit fill -> becomes Closed, save Review check-in.
    fireEvent.click(within(live).getByRole('tab', { name: /SPY/ }))
    const spyTrade = await screen.findByRole('region', { name: 'Your trade' })
    fireEvent.click(within(spyTrade).getByRole('button', { name: 'Log exit fill' }))
    const review = await within(live).findByRole('region', { name: 'Review' })
    fireEvent.click(within(review).getByRole('button', { name: 'Entered late' }))
    fireEvent.click(within(review).getByRole('button', { name: 'Save' }))
    expect(await within(review).findByText(/Check-in:/)).toHaveTextContent('Entered late')

    // Zero backend mutations happened during the entire Sample Day loop.
    expect(calls.some((c) => c.key.startsWith('POST /api/v2/events'))).toBe(false)

    // Simulate alert button replays the toast, and Exit sample cleans it up.
    fireEvent.click(screen.getByRole('button', { name: 'Simulate alert' }))
    expect(await screen.findByText('NVDA hit $141.75 — your planned entry')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Exit sample' }))
    expect(screen.queryByText('NVDA hit $141.75 — your planned entry')).toBeNull()
    expect(screen.queryByText('Sample data')).toBeNull()
  })
})
