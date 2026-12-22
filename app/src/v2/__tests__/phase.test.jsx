import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { phaseOf, nextStep, chaseCheck, openHeat, nextEarnings } from '../phase.js'
import { liveChartModel, niceTicks, spreadPills } from '../liveChart.js'
import { TradeSection, WIDEN_PAUSE_S } from '../TradeSection.jsx'

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('phases and the Next line', () => {
  it('maps block states onto four phases', () => {
    expect(phaseOf(null)).toBe('planned')
    expect(['planned', 'watching', 'in_trade', 'done', 'skipped'].map((state) => phaseOf({ state }))).toEqual(['planned', 'watching', 'in_trade', 'closed', 'closed'])
  })
  it('says one quiet next step per phase', () => {
    expect(nextStep({ phase: 'watching' })).toBe('Copy the bracket to your broker. Log your fill once triggered.')
    expect(nextStep({ phase: 'planned', input: { entry: 141.72 } })).toMatch(/Start watching.*\$141\.72/)
    expect(nextStep({ phase: 'in_trade', input: { stop: 140.2, goal: 144.45 } })).toMatch(/get-out \$140\.20, goal \$144\.45/)
    expect(nextStep({ phase: 'closed', event: { fills: [{ side: 'buy' }, { side: 'sell' }], checkIn: null } })).toMatch(/check-in/)
    expect(nextStep({ phase: 'planned', pastDay: true })).toBeNull()
  })
})

describe('chase check', () => {
  it('warns with the new reward-to-risk once price has run past the entry', () => {
    expect(chaseCheck({ entry: 100, stop: 99, goal: 102, livePrice: 99.95 })).toBeNull()
    const c = chaseCheck({ entry: 100, stop: 99, goal: 102, livePrice: 100.4 })
    expect(c.text).toBe('Price is $0.40 past your planned entry. Entering here cuts reward-to-risk from 2.0R to 1.1R.')
    expect(chaseCheck({ entry: 100, stop: 99, goal: 102, livePrice: 102.1 }).text).toMatch(/no reward left/)
  })
})

describe('open heat and earnings', () => {
  it('adds what each open trade loses at its get-out', () => {
    const day = { risk: { lossBudgetLeftCents: 25000 }, events: [
      { state: 'in_trade', current: { stopPrice: 99 }, fills: [{ side: 'buy', price: 100, qty: 50 }] },
      { state: 'done', current: { stopPrice: 10 }, fills: [{ side: 'buy', price: 20, qty: 5 }, { side: 'sell', price: 21, qty: 5 }] },
      { state: 'watching', current: { stopPrice: 1 }, fills: [] }] }
    expect(openHeat(day)).toEqual({ cents: 5000, trades: 1, budgetLeftCents: 25000 })
  })
  it('finds the next earnings date, or says it could not check', () => {
    expect(nextEarnings({ session: '2026-12-21', earnings: null }, 'NVDA')).toBeNull()
    expect(nextEarnings({ session: '2026-12-21', earnings: { items: [] } }, 'NVDA')).toEqual({ date: null })
    expect(nextEarnings({ session: '2026-12-21', earnings: { items: [{ symbol: 'NVDA', date: '2026-12-24' }] } }, 'NVDA')).toEqual({ date: '2026-12-24', days: 3 })
  })
})

describe('live chart model', () => {
  const chart = { symbol: 'NVDA', calendar: { openAt: '2026-12-21T14:30:00Z', closeAt: '2026-12-21T21:00:00Z' },
    bars: [{ t: '2026-12-21T14:30:00Z', o: 100, h: 101, l: 99.5, c: 100.8, v: 1 }, { t: '2026-12-21T14:31:00Z', o: 100.8, h: 101.2, l: 100.5, c: 101, v: 1 }],
    levels: { previousHigh: 101.5, previousLow: 80, openingRange: { high: 101.2, low: 99.5 } } }
  const plan = { entry: 101.3, stop: 100.4, goal: 103.1, windowStartAt: '2026-12-21T14:35:00Z', windowEndAt: '2026-12-21T15:30:00Z' }

  it('scales to the real size, keeps the plan in view and pins far levels to the edge', () => {
    const m = liveChartModel({ chart, plan, width: 900, height: 420 })
    expect(m.width).toBe(900)
    const byK = Object.fromEntries(m.pills.map((p) => [p.k, p]))
    expect(byK.goal.edge).toBeNull()
    expect(byK.previousLow.edge).toBe('below') // $80 would squash the candles
    expect(byK.previousHigh.edge).toBeNull()
    expect(m.lo).toBeGreaterThan(95)
    expect(m.grid.length).toBeGreaterThan(2)
  })
  it('never overlaps pills', () => {
    const out = spreadPills([{ y: 100, py: 100 }, { y: 101, py: 101 }, { y: 102, py: 102 }], 0, 400)
    for (let i = 1; i < out.length; i += 1) expect(out[i].py - out[i - 1].py).toBeGreaterThanOrEqual(21)
  })
  it('picks nice grid steps', () => {
    expect(niceTicks(99.3, 103.6, 5)).toEqual([100, 101, 102, 103])
  })
})

describe('trade guardrails', () => {
  const input = { symbol: 'NVDA', kind: 'trade', entry: 100, stop: 99, goal: 102, riskCents: 10000, live: { state: 'LIVE', price: 100.4 } }
  const day = { session: '2026-12-21', today: '2026-12-21', now: '2026-12-21T15:00:00Z', risk: {} }

  it('shows the chase line next to Copy order', () => {
    render(<TradeSection event={{ id: 'e1', kind: 'trade', state: 'watching', fills: [], current: { sizedQty: 100 } }} input={input} day={day} actions={{}} />)
    expect(screen.getByRole('note')).toHaveTextContent('Price is $0.40 past your planned entry. Entering here cuts reward-to-risk from 2.0R to 1.1R.')
  })

  it('a practice-only Long Shot hides the broker order, but can still record a practice buy', () => {
    render(<TradeSection event={{ id: 'e1', kind: 'trade', state: 'watching', fills: [], current: { sizedQty: 25, sizingInputs: { practiceOnly: true, riskCents: 2500 } } }} input={input} day={day} actions={{}} />)
    expect(screen.queryByRole('button', { name: 'Copy order' })).toBeNull()
    expect(screen.getByText(/Practice only — Long Shot ideas stay off your broker\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Record buy' })).toBeInTheDocument()
  })

  it('moves to break-even at once, but pauses 10 seconds before widening', async () => {
    vi.useFakeTimers()
    const moveStop = vi.fn(async () => {})
    const event = { id: 'e1', kind: 'trade', state: 'in_trade', fills: [{ side: 'buy', price: 100, qty: 100, filledAt: '2026-12-21T14:50:00Z' }], current: { sizedQty: 100 } }
    render(<TradeSection event={event} input={input} day={day} actions={{ moveStop }} />)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Break-even $100.00' })) })
    expect(moveStop).toHaveBeenLastCalledWith('e1', { stopPrice: 100 })
    fireEvent.change(screen.getByLabelText('Move get-out to'), { target: { value: '98.50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Move' }))
    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveTextContent('puts $150 at stake (now $100)')
    const confirm = screen.getByRole('button', { name: 'Widen to $98.50' })
    expect(confirm).toBeDisabled()
    for (let i = 0; i < WIDEN_PAUSE_S; i += 1) await act(async () => { vi.advanceTimersByTime(1000) })
    expect(confirm).toBeEnabled()
    await act(async () => { fireEvent.click(confirm) })
    expect(moveStop).toHaveBeenLastCalledWith('e1', { stopPrice: 98.5, confirmWiden: true })
  })

  it('shows a daily lock / cooldown warning banner above Copy order', () => {
    const { rerender } = render(
      <TradeSection
        event={{ id: 'e1', kind: 'trade', state: 'watching', fills: [], current: { sizedQty: 100 } }}
        input={input}
        day={{ ...day, risk: { locked: true, lockReason: 'daily_loss' } }}
        actions={{}}
      />
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Done for today — loss budget used')
    expect(screen.getByRole('button', { name: 'Copy order' })).toHaveClass('ghost')

    rerender(
      <TradeSection
        event={{ id: 'e1', kind: 'trade', state: 'watching', fills: [], current: { sizedQty: 100 } }}
        input={input}
        day={{ ...day, now: '2026-12-21T15:00:00Z', risk: { locked: false, cooldownUntil: '2026-12-21T15:05:00Z' } }}
        actions={{}}
      />
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Cooldown · watching resumes at 9:05')
  })

  it('says locked in instead of $0 at stake when lowering a winning stop', () => {
    const event = { id: 'e1', kind: 'trade', state: 'in_trade', fills: [{ side: 'buy', price: 100, qty: 100, filledAt: '2026-12-21T14:50:00Z' }], current: { sizedQty: 100 } }
    render(<TradeSection event={event} input={{ ...input, stop: 104 }} day={day} actions={{ moveStop: vi.fn() }} />)
    fireEvent.change(screen.getByLabelText('Move get-out to'), { target: { value: '101' } })
    fireEvent.click(screen.getByRole('button', { name: 'Move' }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('keeps $100 locked in (now $400 locked in)')
  })

  it('refreshes FillForm when plan version changes and supports Use live quick-fill', () => {
    const { rerender } = render(
      <TradeSection
        event={{ id: 'e1', kind: 'trade', state: 'planned', fills: [], current: { id: 'v1', sizedQty: 100 } }}
        input={input}
        day={day}
        actions={{}}
      />
    )
    expect(screen.getByLabelText('I got in at')).toHaveValue('100.00')
    expect(screen.getByLabelText('Shares')).toHaveValue('100')

    rerender(
      <TradeSection
        event={{ id: 'e1', kind: 'trade', state: 'planned', fills: [], current: { id: 'v2', sizedQty: 50 } }}
        input={{ ...input, entry: 101.25, live: { state: 'LIVE', price: 101.5 } }}
        day={day}
        actions={{}}
      />
    )
    expect(screen.getByLabelText('I got in at')).toHaveValue('101.25')
    expect(screen.getByLabelText('Shares')).toHaveValue('50')
    fireEvent.click(screen.getByRole('button', { name: 'Use live $101.50' }))
    expect(screen.getByLabelText('I got in at')).toHaveValue('101.50')
  })

  it('MoveStop alertdialog focuses Keep, closes on Escape, and restores focus to input', () => {
    const event = { id: 'e1', kind: 'trade', state: 'in_trade', fills: [{ side: 'buy', price: 100, qty: 100, filledAt: '2026-12-21T14:50:00Z' }], current: { sizedQty: 100 } }
    render(<TradeSection event={event} input={input} day={day} actions={{ moveStop: vi.fn() }} />)
    const stopInput = screen.getByLabelText('Move get-out to')
    fireEvent.change(stopInput, { target: { value: '98.50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Move' }))
    const keepBtn = screen.getByRole('button', { name: 'Keep $99.00' })
    expect(keepBtn).toHaveFocus()
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByLabelText('Move get-out to')).toHaveFocus()
  })
})

describe('held risk bar', () => {
  it('shows what is locked in once the get-out is at or above the buy', async () => {
    const { RiskRewardBar } = await import('../DecisionSheet.jsx')
    const { container } = render(<RiskRewardBar entry={612} stop={612.5} goal={618} riskCents={10000} held={{ buy: 612.1, qty: 33 }} />)
    expect(container.textContent).toContain('+$13.20 locked in at $612.50')
    expect(container.textContent).toContain('Bought at $612.10 · 33 shares')
  })
})
