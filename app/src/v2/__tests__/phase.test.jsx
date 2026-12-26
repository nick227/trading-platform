import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { phaseOf, nextStep, chaseCheck, openHeat, nextEarnings } from '../phase.js'
import { liveChartModel, niceTicks, spreadPills } from '../liveChart.js'

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('phases and the Next line', () => {
  it('maps block states onto four phases', () => {
    expect(phaseOf(null)).toBe('planned')
    expect(['planned', 'watching', 'in_trade', 'done', 'skipped'].map((state) => phaseOf({ state }))).toEqual(['planned', 'watching', 'in_trade', 'closed', 'closed'])
  })
  it('says one quiet next step per phase', () => {
    expect(nextStep({ phase: 'watching' })).toBe('Copy the bracket to your broker. Log your fill once triggered.')
    expect(nextStep({ phase: 'planned', input: { entry: 141.72 } })).toMatch(/Start watching.*\$141\.72/)
    expect(nextStep({ phase: 'in_trade', input: { stop: 140.2, goal: 144.45 } })).toMatch(/stop \$140\.20, target \$144\.45/)
    expect(nextStep({ phase: 'closed', event: { fills: [{ side: 'buy' }, { side: 'sell' }], checkIn: null } })).toMatch(/followed your plan/)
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
    // "None" only up to the last date the calendar covers, and never from a calendar more than a week old.
    expect(nextEarnings({ session: '2026-12-21', earnings: { items: [] } }, 'NVDA')).toBeNull()
    expect(nextEarnings({ session: '2026-12-21', earnings: { items: [], windowTo: '2027-03-21', fetchedAt: '2026-12-21T11:00:00Z' } }, 'NVDA')).toEqual({ date: null, through: '2027-03-21' })
    expect(nextEarnings({ session: '2026-12-21', earnings: { items: [], windowTo: '2027-03-21', fetchedAt: '2026-12-01T11:00:00Z' } }, 'NVDA')).toBeNull()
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

describe('Report #5 safety & honest failures', () => {
  const input = { symbol: 'NVDA', kind: 'trade', entry: 100, stop: 99, goal: 102, riskCents: 10000, live: { state: 'LIVE', price: 100.4 } }
  const day = { session: '2026-12-21', today: '2026-12-21', now: '2026-12-21T15:00:00Z', risk: {} }

  it('CopyButton shows honest failure message when clipboard write fails', async () => {
    const { CopyButton } = await import('../alerts.jsx')
    const orig = navigator.clipboard
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(async () => { throw new Error('denied') }) },
    })
    try {
      render(<CopyButton text="BUY 10 SPY" label="Copy order" />)
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy order' })) })
      expect(screen.getByRole('button', { name: 'Copy failed — select text' })).toBeInTheDocument()
    } finally {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: orig })
    }
  })

})

describe('noPlanText', () => {
  const cal = { openAt: '2026-12-28T14:30:00Z', closeAt: '2026-12-28T21:00:00Z' }
  it('is true to when it is read', async () => {
    const { noPlanText } = await import('../phase.js')
    expect(noPlanText({ session: '2026-12-29', today: '2026-12-28', calendar: cal })).toBe('Suggestions for this day arrive after the previous day’s close.')
    expect(noPlanText({ session: '2026-12-28', today: '2026-12-28', now: '2026-12-28T13:00:00Z', calendar: cal })).toBe('Today’s suggestions arrive before the open.')
    expect(noPlanText({ session: '2026-12-28', today: '2026-12-28', now: '2026-12-28T16:00:00Z', calendar: cal })).toBe('Today’s suggestions didn’t arrive.')
  })
})
