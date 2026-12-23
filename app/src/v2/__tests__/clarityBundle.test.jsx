import { setDisplayZone } from '../../../../server/src/v2/displayTime.js'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { resetSessionCache } from '../../api/profileClient.js'
import { PlanTradeModal } from '../PlanTradeModal.jsx'
import { DayNextStrip } from '../DayNextStrip.jsx'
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

  it('auto-opens Ideas tab when 0 trades are scheduled and shows the Start Here empty card', async () => {
    const IDEA = {
      id: 'p1',
      symbol: 'SPY',
      setupId: 'pd_reclaim',
      setupVersion: 'v1',
      source: 'backfill',
      windowStartAt: '2026-12-21T15:30:00.000Z',
      windowEndAt: '2026-12-21T17:00:00.000Z',
      rules: { entry: 600, stop: 599, goal: 602 },
    }
    mockApi({ day: { plan: { published: true, predictions: [IDEA] } } })
    render(<App />)
    const details = await screen.findByRole('region', { name: 'Details' })
    expect(await within(details).findByRole('tab', { name: /Ideas \(1\)/ })).toHaveAttribute('aria-selected', 'true')
    const startHere = screen.getByRole('region', { name: 'Start here' })
    expect(startHere).toHaveTextContent('Click + Schedule on an idea on the right →')
    expect(screen.getByRole('status', { name: 'Your day next step' })).toHaveTextContent('Pick 1–3 trades from Ideas (1 ready)')
  })

  it('enters Sample Day sandbox with Watching, In trade, and Closed trades, and exits cleanly', async () => {
    mockApi()
    render(<App />)
    const startHere = await screen.findByRole('region', { name: 'Start here' })
    fireEvent.click(within(startHere).getByRole('button', { name: 'Try a sample day' }))

    expect(await screen.findByText('Sample data')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /NVDA · Buy @ \$141\.72/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /SPY · In @ \$600\.00/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /AAPL · \+\$180/ })).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Your day next step' })).toHaveTextContent('In SPY')

    fireEvent.click(screen.getByRole('button', { name: 'Exit sample' }))
    expect(screen.queryByText('Sample data')).toBeNull()
    expect(await screen.findByRole('region', { name: 'Start here' })).toBeInTheDocument()
  })

  it('keeps the 3-column left rail open by default on desktop with clean MonthCalendar & Partner, and persists collapse', async () => {
    mockApi()
    const { container, unmount } = render(<App />)
    const banner = await screen.findByRole('banner')
    const app = () => container.querySelector('.app')

    // Expanded 3-column desktop default: left rail is visible with clean MonthCalendar + Ask AI.
    expect(app()).not.toHaveClass('left-collapsed')
    const left = container.querySelector('aside.left')
    expect(left).toBeInTheDocument()
    expect(await within(left).findByText('December 2026')).toBeInTheDocument()
    expect(within(left).queryByRole('group', { name: 'Calendar dots' })).toBeNull()
    expect(within(left).queryByLabelText('Legend')).toBeNull()
    const ai = within(left).getByRole('region', { name: 'Partner' })
    expect(ai).toHaveTextContent('Suggests edits · never trades')
    expect(await within(ai).findByText('AI is off right now. Setup steps and common questions still work.')).toBeInTheDocument()
    expect(within(ai).getByRole('button', { name: 'How is my position size worked out?' })).toBeInTheDocument()
    expect(within(banner).queryByRole('button', { name: 'Partner' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Open month calendar' })).toBeNull()

    // Collapse left rail -> persists in localStorage, surfaces date popover + TopBar Ask AI slide-over drawer.
    fireEvent.click(within(left).getByRole('button', { name: 'Collapse sidebar' }))
    expect(app()).toHaveClass('left-collapsed')
    expect(container.querySelector('aside.left')).toBeNull()
    expect(window.localStorage.getItem('cadencedesk:leftRailCollapsed')).toBe('1')
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument()

    // MonthCalendar popover opens from date header when collapsed.
    fireEvent.click(screen.getByRole('button', { name: 'Open month calendar' }))
    expect(await screen.findByRole('dialog', { name: 'Month calendar' })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Month calendar' })).toBeNull()

    // Slide-over Ask AI drawer toggles from TopBar button when collapsed.
    const drawerShell = container.querySelector('.ai-drawer-shell')
    expect(drawerShell).not.toHaveClass('open')
    fireEvent.click(within(banner).getByRole('button', { name: 'Partner' }))
    expect(drawerShell).toHaveClass('open')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(drawerShell).not.toHaveClass('open')

    // Re-mounting reads persisted collapsed state; expanding restores the left rail.
    unmount()
    const remount = render(<App />)
    await screen.findByRole('banner')
    expect(remount.container.querySelector('.app')).toHaveClass('left-collapsed')
    expect(remount.container.querySelector('aside.left')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }))
    expect(remount.container.querySelector('.app')).not.toHaveClass('left-collapsed')
    expect(remount.container.querySelector('aside.left')).toBeInTheDocument()
    expect(within(screen.getByRole('banner')).queryByRole('button', { name: 'Partner' })).toBeNull()
    expect(window.localStorage.getItem('cadencedesk:leftRailCollapsed')).toBe('0')
  })

  it('opens clickable risk-limits explainer popover from TopBar budget pill', async () => {
    mockApi()
    render(<App />)
    const banner = await screen.findByRole('banner')
    const budgetBtn = await within(banner).findByRole('button', { name: '$250 left · 3 trades' })
    fireEvent.click(budgetBtn)
    const popover = screen.getByRole('region', { name: 'Risk limits' })
    expect(popover).toHaveTextContent('Sizing & daily limits')
    expect(popover).toHaveTextContent('$100')
    expect(popover).toHaveTextContent('$250')
    expect(popover).toHaveTextContent('3 / day')
    expect(within(popover).getByRole('link', { name: 'Edit risk limits →' })).toHaveAttribute('href', '/settings/risk')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Risk limits' })).toBeNull()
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
    const dialog = screen.getByRole('dialog', { name: /Schedule trade/ })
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

  it('renders adaptive DayNextStrip states for planned, watching, in_trade, and post-close', () => {
    const base = dayPayload()
    const onWatchAll = vi.fn()
    const onOpenLive = vi.fn()
    const onReviewDay = vi.fn()
    const onPlanTomorrow = vi.fn()

    const { rerender } = render(
      <DayNextStrip
        day={{ ...base, events: [{ id: 'e1', kind: 'trade', symbol: 'NVDA', state: 'planned', current: { sizedQty: 50, entryPrice: '141' } }] }}
        onWatchAll={onWatchAll}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Watch all' }))
    expect(onWatchAll).toHaveBeenCalledTimes(1)

    rerender(
      <DayNextStrip
        day={{ ...base, events: [{ id: 'e1', kind: 'trade', symbol: 'NVDA', state: 'watching', current: { sizedQty: 50, entryPrice: '141.00' } }] }}
        onOpenLive={onOpenLive}
      />,
    )
    expect(screen.getByRole('status', { name: 'Your day next step' })).toHaveTextContent('Watching NVDA @ $141.00 ($0.50 away)')
    fireEvent.click(screen.getByRole('button', { name: 'Open Live →' }))
    expect(onOpenLive).toHaveBeenCalledWith('NVDA')

    rerender(
      <DayNextStrip
        day={{
          ...base,
          events: [{
            id: 'e1',
            kind: 'trade',
            symbol: 'NVDA',
            state: 'in_trade',
            fills: [{ side: 'buy', price: 140, qty: 50 }],
            current: { sizedQty: 50, entryPrice: '140.00', stopPrice: '138.00' },
          }],
        }}
        onOpenLive={onOpenLive}
      />,
    )
    expect(screen.getByRole('status', { name: 'Your day next step' })).toHaveTextContent('In NVDA · +$25 · Stop $138.00')
    expect(screen.getByRole('button', { name: 'Manage in Live →' })).toBeInTheDocument()

    rerender(
      <DayNextStrip
        day={{
          ...base,
          marketOpen: false,
          risk: { ...base.risk, realizedPnlCents: 12_000 },
          events: [{ id: 'e1', kind: 'trade', symbol: 'NVDA', state: 'done', fills: [{ side: 'buy', price: 140, qty: 50 }, { side: 'sell', price: 142.4, qty: 50 }], current: { sizedQty: 50 } }],
        }}
        onReviewDay={onReviewDay}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Review today →' }))
    expect(onReviewDay).toHaveBeenCalledTimes(1)

    rerender(
      <DayNextStrip
        day={{ ...base, marketOpen: false, events: [] }}
        onPlanTomorrow={onPlanTomorrow}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Plan tomorrow’s session →' }))
    expect(onPlanTomorrow).toHaveBeenCalledTimes(1)
  })
})
