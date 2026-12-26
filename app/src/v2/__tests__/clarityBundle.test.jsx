import { setDisplayZone } from '../../../../server/src/v2/displayTime.js'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { resetSessionCache } from '../../api/profileClient.js'
import { PlanTradeModal } from '../PlanTradeModal.jsx'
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
  globalThis.fetch = vi.fn(async (input, init = {}) => {
    const url = new URL(String(input), 'http://localhost')
    const key = `${init.method ?? 'GET'} ${url.pathname}`
    const route = routes[key]
    if (route) {
      const [body, status = 200] = route(init.body ? JSON.parse(init.body) : null)
      return { ok: status < 400, status, statusText: '', json: async () => body }
    }
    const json = (body, status = 200) => ({ ok: status < 400, status, statusText: '', json: async () => body })
    if (url.pathname === '/api/auth/me') return json(USER)
    if (url.pathname === '/api/v2/day') return json({ data: dayPayload(url.searchParams.get('session') ?? '2026-12-21', day) })
    if (url.pathname === '/api/v2/month') return json({ data: monthPayload(url.searchParams.get('month')) })
    if (url.pathname === '/api/v2/alerts') return json({ data: { alerts: [], now: '2026-12-21T15:15:00.000Z' } })
    if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled: false, model: 'gpt-5.4-mini', budgetCents: 2500, spentCents: 0 } })
    if (url.pathname === '/api/v2/settings') return json({ data: { preferences: { displayTimezone: 'America/Chicago', soundEnabled: false, browserNotifications: false } } })
    return json({ data: {} })
  })
}

describe('Phase 1 Clarity Bundle', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetSessionCache()
    setDisplayZone('America/Chicago')
    window.history.replaceState(null, '', '/')
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-21T15:15:00.000Z') })
  })
  afterEach(() => {
    resetSessionCache()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('lands on the real day: suggestions on the grid, the rail explains the day, no sample and no Start Here card', async () => {
    const IDEA = {
      id: 'p1', session: '2026-12-21', symbol: 'SPY', setupId: 'pd_reclaim', setupVersion: 'v1', source: 'backfill',
      windowStartAt: '2026-12-21T15:30:00.000Z', windowEndAt: '2026-12-21T17:00:00.000Z',
      rules: { entry: 600, stop: 599, goal: 602 }, evidence: { verdict: 'no_proven_edge', backtest: { n: 214, avg_r: 0.0239, goal_rate: 0.22, stock_days: 254 } },
    }
    const posted = []
    mockApi({
      day: { plan: { published: true, predictions: [IDEA] } },
      routes: { 'POST /api/v2/events': (body) => { posted.push(body); return [{ data: { event: { id: 'e1', symbol: 'SPY', kind: 'trade', session: '2026-12-21' }, current: { sizedQty: 100, windowEndAt: IDEA.windowEndAt } } }] } },
    })
    render(<App />)
    const grid = await screen.findByRole('region', { name: 'Trading day' })
    expect(await within(grid).findByRole('button', { name: /SPY · Above \$600\.00/ })).toBeInTheDocument()
    // The right rail plans the day; it does not repeat the schedule.
    const plan = screen.getByRole('region', { name: 'Daily planning' })
    expect(within(plan).getByRole('region', { name: 'Why these' })).toHaveTextContent('None has a proven edge yet')
    expect(within(plan).queryByRole('button', { name: /SPY.*Suggested/ })).toBeNull()
    expect(screen.queryByText(/sample/i)).toBeNull()
    expect(screen.queryByRole('region', { name: 'Start here' })).toBeNull()
    expect(screen.queryByRole('tab', { name: /Ideas/ })).toBeNull()

    // Clicking it on the schedule opens it in the right rail: the plan as if/then steps, the amount, one main button.
    fireEvent.click(within(grid).getByRole('button', { name: /SPY · Above \$600\.00/ }))
    const trade = await screen.findByRole('region', { name: 'SPY trade' })
    expect(trade).toHaveTextContent('Suggested trade')
    expect(trade).toHaveTextContent('SPY trades above $600.00 (Friday’s high), between 9:30 AM and 11 AM CT.')
    expect(trade).toHaveTextContent('If neither happens, sell by 2:55 PM.')
    expect(trade).toHaveTextContent('100 shares')
    expect(within(trade).queryByRole('img')).toBeNull() // no chart
    expect(within(trade).getByRole('region', { name: 'Alpha Engine evidence' })).toHaveTextContent('Practice · no proven edge')
    expect(screen.getByRole('region', { name: 'Trading day' })).toBeInTheDocument() // the schedule stays in view
    fireEvent.change(within(trade).getByRole('textbox', { name: 'Risk in dollars' }), { target: { value: '50' } })
    expect(trade).toHaveTextContent('50 shares')
    fireEvent.click(within(trade).getByRole('button', { name: 'Add to schedule' }))
    await waitFor(() => expect(posted).toEqual([{ predictionId: 'p1', riskCents: 5000 }]))
  })

  it('keeps the month in the left rail, Partner behind its launcher, and remembers a collapsed calendar', async () => {
    mockApi()
    const { container, unmount } = render(<App />)
    const banner = await screen.findByRole('banner')
    const app = () => container.querySelector('.app')

    // Desktop default: the month is in the left rail; Partner is not a column.
    expect(app()).not.toHaveClass('left-collapsed')
    const left = container.querySelector('aside.left')
    expect(left).toBeInTheDocument()
    expect(await within(left).findByText('December 2026')).toBeInTheDocument()
    expect(within(left).queryByRole('region', { name: 'Partner' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Open month calendar' })).toBeNull()

    // Partner slides over from the top bar and Esc closes it.
    const drawerShell = container.querySelector('.ai-drawer-shell')
    expect(drawerShell).not.toHaveClass('open')
    fireEvent.click(screen.getByRole('button', { name: /Open Partner/ }))
    expect(drawerShell).toHaveClass('open')
    const ai = within(drawerShell).getByRole('region', { name: 'Partner' })
    expect(ai).not.toHaveTextContent(/never trades|AI is off|Today’s limits|Welcome|Getting started/)
    expect(await within(ai).findByRole('button', { name: 'How is my position size worked out?' })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(drawerShell).not.toHaveClass('open')

    // Collapsing the calendar persists; the date header then opens the month.
    fireEvent.click(within(left).getByRole('button', { name: 'Collapse calendar' }))
    expect(app()).toHaveClass('left-collapsed')
    expect(container.querySelector('aside.left')).toBeNull()
    expect(window.localStorage.getItem('cadencedesk:leftRailCollapsed')).toBe('1')
    fireEvent.click(screen.getByRole('button', { name: 'Open month calendar' }))
    expect(await screen.findByRole('dialog', { name: 'Month calendar' })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Month calendar' })).toBeNull()

    unmount()
    const remount = render(<App />)
    await screen.findByRole('banner')
    expect(remount.container.querySelector('.app')).toHaveClass('left-collapsed')
    fireEvent.click(screen.getByRole('button', { name: 'Show calendar' }))
    expect(remount.container.querySelector('aside.left')).toBeInTheDocument()
    expect(window.localStorage.getItem('cadencedesk:leftRailCollapsed')).toBe('0')
  })

  it('the top bar shows the risk style as a link, not a budget that limits trading', async () => {
    mockApi()
    render(<App />)
    const banner = await screen.findByRole('banner')
    expect(await within(banner).findByRole('link', { name: 'Standard · $100 a trade' })).toHaveAttribute('href', '/settings/risk')
    expect(within(banner).queryByText(/left ·/)).toBeNull()
  })

  it('pins live Sizing summary math strip and Watch-by-default toggle in PlanTradeModal', async () => {
    const onSchedule = vi.fn(async () => {})
    render(
      <MemoryRouter>
        <PlanTradeModal
          day={dayPayload()}
          symbols={SYMBOLS}
          defaultSymbol="NVDA"
          initialStartMin={600}
          onSchedule={onSchedule}
          onSaveDraft={vi.fn()}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    )
    const dialog = screen.getByRole('dialog', { name: /Your own trade/ })
    fireEvent.change(within(dialog).getByLabelText('Entry'), { target: { value: '140' } })
    fireEvent.change(within(dialog).getByLabelText('Stop'), { target: { value: '138' } })
    fireEvent.change(within(dialog).getByLabelText('Target'), { target: { value: '144' } })

    const summary = within(dialog).getByRole('region', { name: 'Sizing summary' })
    expect(summary).toHaveTextContent('50 shares · Risk $100 (Stop $138.00) · Target +$200 (2.0R)')
    const watchBox = within(dialog).getByRole('checkbox', { name: /Watch & alert automatically/ })
    expect(watchBox).toBeChecked()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }))
    await waitFor(() => expect(onSchedule).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ watchOnSchedule: true })))
  })

})
