import { setDisplayZone } from '../../../../server/src/v2/displayTime.js'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { resetSessionCache } from '../../api/profileClient.js'
import { readUrl, urlFor } from '../urlState.js'
import { DetailsPanel } from '../DetailsPanel.jsx'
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

describe('Track 2: deep-link focus URL and browser notification click', () => {
  const origNotification = window.Notification

  beforeEach(() => {
    window.localStorage.clear()
    resetSessionCache()
    setDisplayZone('America/Chicago')
    window.history.replaceState(null, '', '/')
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(420)
  })
  afterEach(() => {
    window.Notification = origNotification
    resetSessionCache()
    vi.restoreAllMocks()
  })

  it('parses valid ?focus=trade and omits focus on clean canonical URLs', () => {
    expect(readUrl('/live', '?ticker=nvda&focus=trade')).toEqual({ view: 'live', ticker: 'NVDA', day: null, focus: 'trade' })
    expect(readUrl('/live', '?ticker=NVDA&focus=invalid').focus).toBeNull()
    expect(urlFor({ view: 'live', ticker: 'NVDA' })).toBe('/live?ticker=NVDA')
    expect(urlFor({ view: 'live', ticker: 'NVDA', focus: 'trade' })).toBe('/live?ticker=NVDA&focus=trade')
  })

  it('deep-links /live?ticker=NVDA&focus=trade straight to Your trade and clears focus param', async () => {
    window.history.replaceState(null, '', '/live?ticker=NVDA&focus=trade')
    const ev = {
      id: 'e-nvda',
      symbol: 'NVDA',
      kind: 'trade',
      state: 'watching',
      current: { entryPrice: '140.5', stopPrice: '139', goalPrice: '144', sizedQty: 66, windowStartAt: '2026-12-21T15:00:00Z', windowEndAt: '2026-12-21T17:00:00Z' },
      fills: [],
      alerts: [],
    }
    globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input), 'http://localhost')
      const json = (data) => ({ ok: true, status: 200, statusText: '', json: async () => data })
      if (url.pathname === '/api/auth/me') return json(USER)
      if (url.pathname === '/api/v2/day') return json({ data: dayPayload('2026-12-21', { events: [ev] }) })
      if (url.pathname === '/api/v2/month') return json({ data: { month: '2026-12', today: '2026-12-21', days: [] } })
      if (url.pathname === '/api/v2/chart') return json({ data: { symbol: 'NVDA', calendar: dayPayload().calendar, bars: [], prior: [], levels: {} } })
      if (url.pathname === '/api/v2/alerts') return json({ data: { alerts: [], now: '2026-12-21T15:15:00.000Z' } })
      if (url.pathname === '/api/v2/settings') return json({ data: { preferences: { displayTimezone: 'America/Chicago', soundEnabled: false, browserNotifications: false } } })
      return json({ data: {} })
    })
    render(<App />)
    // The full suite runs files in parallel; the desk's first render can take over a second under that load.
    const trade = await screen.findByRole('region', { name: 'Your trade' }, { timeout: 5000 })
    expect(within(trade).getByRole('button', { name: 'Log buy fill' })).toBeInTheDocument()
    await waitFor(() => expect(window.location.search).toBe('?ticker=NVDA'))
  })

  it('clicking a native browser Notification focuses window and opens Live for the alert ticker', async () => {
    const created = []
    class MockNotification {
      static permission = 'granted'
      constructor(title, opts) {
        this.title = title
        this.opts = opts
        this.close = vi.fn()
        this.onclick = null
        created.push(this)
      }
    }
    window.Notification = MockNotification
    const focusSpy = vi.spyOn(window, 'focus').mockImplementation(() => {})
    const ev = {
      id: 'e1',
      symbol: 'NVDA',
      kind: 'trade',
      state: 'watching',
      current: { entryPrice: '140.5', stopPrice: '139', goalPrice: '144', sizedQty: 66, windowStartAt: '2026-12-21T15:00:00Z', windowEndAt: '2026-12-21T17:00:00Z' },
      fills: [],
      alerts: [],
    }
    globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input), 'http://localhost')
      const json = (data) => ({ ok: true, status: 200, statusText: '', json: async () => data })
      if (url.pathname === '/api/auth/me') return json(USER)
      if (url.pathname === '/api/v2/day') return json({ data: dayPayload('2026-12-21', { events: [ev] }) })
      if (url.pathname === '/api/v2/month') return json({ data: { month: '2026-12', today: '2026-12-21', days: [] } })
      if (url.pathname === '/api/v2/alerts') {
        return json({ data: { alerts: [{ id: 'al-1', eventId: 'e1', symbol: 'NVDA', kind: 'trigger', sentence: 'NVDA hit $140.50', firedAt: '2026-12-21T15:15:00.000Z', feed: 'iex' }], now: '2026-12-21T15:15:00.000Z' } })
      }
      if (url.pathname === '/api/v2/settings') return json({ data: { preferences: { displayTimezone: 'America/Chicago', soundEnabled: false, browserNotifications: true } } })
      return json({ data: {} })
    })
    render(<App />)
    await waitFor(() => expect(created.length).toBeGreaterThan(0))
    created[0].onclick?.()
    expect(focusSpy).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(window.location.pathname).toBe('/live'))
    expect(window.location.search).toContain('ticker=NVDA')
  })
})

describe('Weekly Review card in DetailsPanel Past tab', () => {
  afterEach(() => vi.restoreAllMocks())

  it('loads /v2/review/weekly lazily on Past tab and displays adherence, P&L, slippage, and best window', async () => {
    const fetchUrls = []
    globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input), 'http://localhost')
      fetchUrls.push(url.pathname)
      const json = (data) => ({ ok: true, status: 200, statusText: '', json: async () => data })
      if (url.pathname === '/api/v2/events/agenda') return json({ data: { upcoming: [], past: [] } })
      if (url.pathname === '/api/v2/review/weekly') {
        return json({
          data: {
            windowDays: 7,
            totalTrades: 4,
            realizedPnlCents: 24_500,
            adherence: { followed: 3, broke: 1, pct: 75 },
            avgEntrySlippageCents: 4,
            byWindow: [{ id: 'open', label: 'Open (8:30–9:30)', trades: 2, pnlCents: 18_000 }],
          },
        })
      }
      return json({ data: {} })
    })

    const day = dayPayload()
    render(
      <DetailsPanel
        selected={null}
        day={day}
        today={day}
        onClose={() => {}}
        onSelect={() => {}}
        actions={{}}
      />,
    )
    expect(fetchUrls).not.toContain('/api/v2/review/weekly')
    fireEvent.click(screen.getByRole('tab', { name: 'Past' }))
    const card = await screen.findByRole('region', { name: 'Weekly review' })
    expect(card).toHaveTextContent('7-day review')
    expect(card).toHaveTextContent('+$245')
    expect(card).toHaveTextContent('4 trades')
    expect(card).toHaveTextContent('75% followed plan')
    expect(card).toHaveTextContent('Avg. price difference +$0.04/share')
    expect(card).toHaveTextContent('Best window: Open (8:30–9:30) (+$180)')
  })
})
