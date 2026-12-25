import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TopBar } from '../TopBar.jsx'
import { MonthCalendar } from '../MonthCalendar.jsx'
import { PlanTradeModal } from '../PlanTradeModal.jsx'
import { DetailsPanel } from '../DetailsPanel.jsx'
import { DayGrid } from '../DayGrid.jsx'
import { TradeSection } from '../TradeSection.jsx'
import { PartnerPanel } from '../PartnerPanel.jsx'
import { nextTradingDay } from '../format.js'
import { SettingsAccountPage } from '../../pages/SettingsAccountPage.jsx'

vi.mock('../../shell/shellAuthContext.js', () => ({
  useShellAuth: () => ({ user: { id: 'u1', email: 'trader@example.test', fullName: 'Trader' }, logout: vi.fn() }),
}))

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

const DAY = {
  session: '2026-12-22',
  today: '2026-12-22',
  previousSession: '2026-12-21',
  now: '2026-12-22T15:00:00.000Z',
  marketOpen: true,
  calendar: { openAt: '2026-12-22T14:30:00.000Z', closeAt: '2026-12-22T21:00:00.000Z', earlyClose: false },
  feed: {
    overall: 'LIVE',
    symbols: [{ symbol: 'NVDA', state: 'LIVE', ageMs: 2000, lastPrice: 141.5, slot: 'live' }],
  },
  plan: { published: true, predictions: [] },
  events: [],
  risk: {
    riskPerTradeCents: 10000,
    dailyLossLimitCents: 25000,
    maxTradesPerDay: 3,
    maxConsecutiveLosses: 2,
    autoFlattenAtCt: '14:55',
    lossBudgetLeftCents: 25000,
    tradesTaken: 0,
    tradesLeft: 3,
    locked: false,
  },
}

describe('clarity & deduplication pass', () => {
  it('TopBar shows single compact risk pill, no Zoom/All Stocks, and opens Live prices popover from feed pill', () => {
    render(
      <MemoryRouter>
        <TopBar today={DAY} view="schedule" onView={() => {}} />
      </MemoryRouter>,
    )
    const banner = screen.getByRole('banner')
    expect(within(banner).getByRole('link', { name: 'Standard · $100 a trade' })).toBeInTheDocument()
    expect(within(banner).queryByRole('group', { name: 'Zoom' })).toBeNull()
    expect(within(banner).queryByLabelText('Stock')).toBeNull()

    const feedBtn = within(banner).getByRole('button', { name: /LIVE/ })
    fireEvent.click(feedBtn)
    const drawer = screen.getByRole('region', { name: 'Feed and broker status' })
    expect(within(drawer).getByText('NVDA')).toBeInTheDocument()
    expect(within(drawer).getByText('$141.50')).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Feed and broker status' })).toBeNull()
    expect(feedBtn).toHaveFocus()
  })

  it('MonthCalendar hides Discipline/P&L toggle and legend when 0 days are graded, shows Skipped once graded', () => {
    const emptyDays = Array.from({ length: 31 }, (_, i) => ({
      date: `2026-12-${String(i + 1).padStart(2, '0')}`,
      isSession: true,
      trades: 0,
      realizedPnlCents: null,
      processState: i < 20 ? 'inactive' : 'future_planned',
    }))
    const { rerender } = render(
      <MonthCalendar month="2026-12" data={{ month: '2026-12', days: emptyDays }} selected="2026-12-22" onPick={() => {}} onMonth={() => {}} />,
    )
    expect(screen.queryByRole('group', { name: 'Calendar dots' })).toBeNull()
    expect(screen.queryByLabelText('Legend')).toBeNull()

    const gradedDays = emptyDays.map((d, i) => (i === 17 ? { ...d, processState: 'clean', trades: 1, realizedPnlCents: 12000 } : d))
    rerender(
      <MonthCalendar month="2026-12" data={{ month: '2026-12', days: gradedDays }} selected="2026-12-22" onPick={() => {}} onMonth={() => {}} />,
    )
    expect(screen.getByRole('button', { name: 'Discipline' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'P&L' })).toBeInTheDocument()
    expect(screen.getByLabelText('Legend')).toHaveTextContent('Skipped')
    expect(screen.getByLabelText('Legend')).not.toHaveTextContent('Waited')
  })

  it('Right rail renders tight queue cards with [Watch]/[Review], omits redundant Planned badge, Budget card, and Live prices', () => {
    const planned = {
      id: 'e1',
      kind: 'trade',
      symbol: 'NVDA',
      state: 'planned',
      fills: [],
      alerts: [],
      current: {
        entryPrice: '141.72',
        stopPrice: '139.00',
        goalPrice: '144.45',
        sizedQty: 36,
        windowStartAt: '2026-12-22T15:30:00.000Z',
        windowEndAt: '2026-12-22T17:00:00.000Z',
        sizingInputs: { riskCents: 10000 },
      },
    }
    const setState = vi.fn(async () => {})
    render(
      <DetailsPanel selected={null} day={{ ...DAY, events: [planned] }} today={DAY} onClose={() => {}} onSelect={() => {}} actions={{ setState }} />,
    )
    const details = screen.getByRole('region', { name: 'Details' })
    expect(within(details).getByText('NVDA · 36 sh @ $141.72')).toBeInTheDocument()
    expect(within(details).getByText('Stop $139.00 · Target $144.45 · Risk $97.92 → +$98.28')).toBeInTheDocument()
    expect(within(details).queryByText('Planned')).toBeNull()
    expect(within(details).queryByRole('heading', { name: 'Budget' })).toBeNull()
    expect(within(details).queryByText(/Live prices/)).toBeNull()
    expect(within(details).queryByRole('button', { name: 'Day results' })).toBeNull()

    fireEvent.click(within(details).getByRole('button', { name: 'Watch' }))
    expect(setState).toHaveBeenCalledWith('e1', 'watching')
    expect(within(details).getByRole('button', { name: 'Review' })).toBeInTheDocument()
  })

  it('TopBar shows always-visible Broker: Reminders pill and beta broker popover', () => {
    render(
      <MemoryRouter>
        <TopBar today={DAY} view="schedule" onView={() => {}} />
      </MemoryRouter>,
    )
    const banner = screen.getByRole('banner')
    const brokerBtn = within(banner).getByRole('button', { name: /LIVE.*Reminders/ })
    fireEvent.click(brokerBtn)
    const drawer = screen.getByRole('region', { name: 'Feed and broker status' })
    expect(drawer).toHaveTextContent('Reminders')
    expect(drawer).toHaveTextContent('Active')
    expect(drawer).toHaveTextContent('Alpaca')
    expect(drawer).toHaveTextContent('Charles Schwab')
    expect(drawer).toHaveTextContent('Routing disabled')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Feed and broker status' })).toBeNull()
    expect(brokerBtn).toHaveFocus()
  })

  it('TradeSection shows disabled broker routing button and quick exit presets', () => {
    const heldEvent = {
      id: 'e1',
      kind: 'trade',
      state: 'in_trade',
      fills: [{ side: 'buy', price: 141.72, qty: 36, filledAt: '2026-12-22T15:05:00Z' }],
      current: { id: 'v1', sizedQty: 36 },
    }
    const input = { symbol: 'NVDA', kind: 'trade', entry: 141.72, stop: 139.0, goal: 144.45, riskCents: 10000, live: { state: 'LIVE', price: 142.5 } }
    render(<TradeSection event={heldEvent} input={input} day={DAY} actions={{}} />)
    expect(screen.getByRole('button', { name: 'Close at broker · Soon' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Target $144.45' }))
    expect(screen.getByLabelText('Exit price')).toHaveValue('144.45')
    fireEvent.click(screen.getByRole('button', { name: 'Stop $139.00' }))
    expect(screen.getByLabelText('Exit price')).toHaveValue('139.00')
  })

  it('PartnerPanel renders compact collapsed bar and calls onToggleCollapse', () => {
    const onToggleCollapse = vi.fn()
    render(<PartnerPanel collapsed onToggleCollapse={onToggleCollapse} session="2026-12-22" />)
    fireEvent.click(screen.getByRole('button', { name: /Partner/ }))
    expect(onToggleCollapse).toHaveBeenCalledWith(false)
  })

  it('DetailsPanel agenda tabs fetch upcoming & past trades and jump to their session', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          today: '2026-12-22',
          upcoming: [{ id: 'u1', session: '2026-12-23', symbol: 'AAPL', sizedQty: 50, entryPrice: 230, stopPrice: 228, goalPrice: 234, windowStartAt: '2026-12-23T14:35:00Z', windowEndAt: '2026-12-23T15:30:00Z' }],
          past: [{ id: 'p1', session: '2026-12-18', symbol: 'SPY', state: 'done', checkIn: 'followed', position: { buy: 600, sell: 602, pnlCents: 20000, r: 2 } }],
        },
      }),
    }))
    const onPickSession = vi.fn()
    render(<DetailsPanel selected={null} day={DAY} today={DAY} onClose={() => {}} onSelect={() => {}} actions={{}} onPickSession={onPickSession} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Upcoming' }))
    const upRow = await screen.findByRole('button', { name: /AAPL · 50 sh @ \$230\.00/ })
    fireEvent.click(upRow)
    expect(onPickSession).toHaveBeenCalledWith('2026-12-23', 'u1')

    fireEvent.click(screen.getByRole('tab', { name: 'Past' }))
    const pastRow = await screen.findByRole('button', { name: /SPY.*Bought \$600\.00 → Sold \$602\.00/ })
    expect(pastRow).toHaveTextContent('+$200 (+2.0R)')
    expect(pastRow).toHaveTextContent('Followed')
  })

  it('Day results link appears on past days and post-close with logged trades', () => {
    const pastDay = { ...DAY, session: '2026-12-21', today: '2026-12-22' }
    const onSelect = vi.fn()
    render(<DetailsPanel selected={null} day={pastDay} today={DAY} onClose={() => {}} onSelect={onSelect} actions={{}} />)
    const btn = screen.getByRole('button', { name: 'Day results' })
    fireEvent.click(btn)
    expect(onSelect).toHaveBeenCalledWith({ id: 'report:results', kind: 'report' })
  })

  it('PlanTradeModal computes live sizing and schedules directly or saves draft', async () => {
    const onSchedule = vi.fn(async () => {})
    const onSaveDraft = vi.fn(async () => {})
    const onClose = vi.fn()
    render(
      <MemoryRouter>
        <PlanTradeModal
          day={DAY}
          symbols={['NVDA', 'SPY']}
          defaultSymbol="NVDA"
          initialStartMin={600}
          onSchedule={onSchedule}
          onSaveDraft={onSaveDraft}
          onClose={onClose}
        />
      </MemoryRouter>,
    )
    const dialog = screen.getByRole('dialog', { name: /Your own trade/ })
    expect(within(dialog).getByLabelText('From')).toHaveValue('10:00')
    expect(within(dialog).getByLabelText('To')).toHaveValue('11:00')
    expect(within(dialog).getByRole('radio', { name: /Reminders only/ })).toBeChecked()
    expect(within(dialog).getByRole('radio', { name: /Route to Alpaca/ })).toBeDisabled()
    expect(within(dialog).getByRole('radio', { name: /Route to Schwab/ })).toBeDisabled()

    fireEvent.change(within(dialog).getByLabelText('Entry'), { target: { value: '141.72' } })
    fireEvent.change(within(dialog).getByLabelText('Stop'), { target: { value: '139.00' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '2R' }))
    expect(within(dialog).getByLabelText('Target')).toHaveValue('147.16')
    fireEvent.change(within(dialog).getByLabelText('Target'), { target: { value: '144.45' } })
    expect(within(dialog).getByRole('status')).toHaveTextContent('36 sh · Risk $97.92 → +$98.28 (1.0R)')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }))
    await waitFor(() => expect(onSchedule).toHaveBeenCalledWith(expect.objectContaining({
      custom: true,
      state: 'planned',
      symbol: 'NVDA',
      entryPrice: '141.72',
      stopPrice: '139.00',
      goalPrice: '144.45',
      windowStartAt: '2026-12-22T16:00:00.000Z',
      windowEndAt: '2026-12-22T17:00:00.000Z',
    }), expect.anything()))
  })

  it('PlanTradeModal supports Edit & Schedule fork with Save as my idea', async () => {
    const onSchedule = vi.fn(async () => {})
    const onSaveDraft = vi.fn(async () => {})
    render(
      <MemoryRouter>
        <PlanTradeModal
          day={DAY}
          symbols={['NVDA', 'SPY']}
          defaultSymbol="NVDA"
          initial={{
            kind: 'prediction',
            prediction: {
              id: 'p1',
              session: '2026-12-22',
              symbol: 'NVDA',
              setupId: 'pd_reclaim',
              windowStartAt: '2026-12-22T15:30:00.000Z',
              windowEndAt: '2026-12-22T17:00:00.000Z',
              rules: { entry: 140, stop: 138, goal: 144 },
            },
          }}
          onSchedule={onSchedule}
          onSaveDraft={onSaveDraft}
          onClose={() => {}}
        />
      </MemoryRouter>,
    )
    const dialog = screen.getByRole('dialog', { name: /Edit & schedule · NVDA/ })
    expect(within(dialog).getByLabelText('Entry')).toHaveValue('140')
    expect(within(dialog).getByLabelText('From')).toHaveValue('09:30')
    fireEvent.change(within(dialog).getByLabelText('Entry'), { target: { value: '141' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save as my idea' }))
    await waitFor(() => expect(onSaveDraft).toHaveBeenCalledWith(expect.objectContaining({
      custom: true,
      state: 'unscheduled',
      symbol: 'NVDA',
      entryPrice: '141',
    }), expect.objectContaining({ kind: 'prediction' })))
  })

  it('DayGrid exposes clickable empty hour slots, ghost preview, and pulse class', () => {
    const onPickHour = vi.fn()
    const { container } = render(
      <DayGrid
        session="2026-12-22"
        day={{
          ...DAY,
          events: [{
            id: 'e9',
            symbol: 'NVDA',
            kind: 'trade',
            state: 'planned',
            current: { entryPrice: '140', stopPrice: '138', goalPrice: '144', sizedQty: 50, windowStartAt: '2026-12-22T15:30:00.000Z', windowEndAt: '2026-12-22T16:30:00.000Z' },
          }],
        }}
        loading={false}
        error={null}
        zoom="hour"
        symbol="ALL"
        selectedId={null}
        onSelect={() => {}}
        onShift={() => {}}
        onPickHour={onPickHour}
        ghostBlock={{ symbol: 'SPY', label: '10 – 11 AM', start: 600, end: 660 }}
        pulseEventId="e9"
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Add your own trade at 10 AM' }))
    expect(onPickHour).toHaveBeenCalledWith(600)
    expect(container.querySelector('.block-ghost')).toHaveTextContent('Preview · SPY')
    expect(container.querySelector('.block-pulse')).toBeInTheDocument()
  })

  it('nextTradingDay advances Friday to Monday', () => {
    expect(nextTradingDay('2026-12-25')).toBe('2026-12-28')
    expect(nextTradingDay('2026-12-22')).toBe('2026-12-23')
  })

  it('SettingsAccountPage does not repeat Ask AI usage (Billing has it)', async () => {
    globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input), 'http://localhost')
      const json = (body) => ({ ok: true, status: 200, json: async () => body })
      if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled: true, spentCents: 5, budgetCents: 2500 } })
      if (url.pathname === '/api/account/2fa') return json({ data: { enabled: false } })
      if (url.pathname === '/api/auth/sessions') return json({ data: [] })
      if (url.pathname === '/api/v2/profiles/me') return json({ data: {} })
      return json({ data: {} })
    })
    render(
      <MemoryRouter>
        <SettingsAccountPage />
      </MemoryRouter>,
    )
    // AI usage lives on Billing only; Account holds profile, time zone and sign-in.
    expect(await screen.findByRole('heading', { name: 'Account' })).toBeInTheDocument()
    expect(screen.queryByText(/this month/)).toBeNull()
  })
})
