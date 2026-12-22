import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { expectedPath, aggregate, smoothPath } from '../expectedPath.js'
import { CandleChart } from '../CandleChart.jsx'
import { gamePlanRows } from '../gamePlan.js'

const PLAN = { setupId: 'orb', entry: 100, stop: 99, goal: 102, windowStartAt: '2026-12-21T14:35:00Z', windowEndAt: '2026-12-21T15:30:00Z' }

describe('expected path', () => {
  it('starts at the latest price, crosses the buy price, and ends at the goal inside the window', () => {
    const start = Date.parse('2026-12-21T14:40:00Z')
    const { main, fail } = expectedPath({ ...PLAN, startAt: start, startPrice: 99.6 })
    expect(main[0]).toEqual({ t: start, p: 99.6 })
    expect(main.at(-1).p).toBe(102)
    expect(main.at(-1).t).toBeLessThan(Date.parse(PLAN.windowEndAt))
    expect(main.some((x) => x.p > 100) && main.some((x) => x.p < 100)).toBe(true)
    expect(fail[0].p).toBeGreaterThanOrEqual(100) // branches off where it crossed the buy price
    expect(fail.at(-1).p).toBe(99)
  })

  it('starts at the window when it is still ahead, and draws nothing for broken levels or a closed window', () => {
    expect(expectedPath({ ...PLAN, startAt: Date.parse('2026-12-21T12:00:00Z') }).main[0].t).toBe(Date.parse(PLAN.windowStartAt))
    expect(expectedPath({ ...PLAN, stop: 101 })).toBeNull()
    expect(expectedPath({ ...PLAN, goal: 99.5 })).toBeNull()
    expect(expectedPath({ ...PLAN, startAt: Date.parse('2026-12-21T15:30:00Z') })).toBeNull()
  })

  it('aggregates minute bars and smooths paths', () => {
    const bars = [0, 1, 2, 5].map((m) => ({ t: new Date(Date.UTC(2026, 11, 21, 14, 30 + m)).toISOString(), o: m, h: m + 1, l: m - 1, c: m + 0.5, v: 10 }))
    expect(aggregate(bars, 5)).toEqual([
      { t: '2026-12-21T14:30:00.000Z', o: 0, h: 3, l: -1, c: 2.5, v: 30 },
      { t: '2026-12-21T14:35:00.000Z', o: 5, h: 6, l: 4, c: 5.5, v: 10 },
    ])
    expect(smoothPath([[0, 0], [10, 10]])).toMatch(/^M0.0,0.0 C/)
  })
})

describe('CandleChart', () => {
  const chart = {
    symbol: 'NVDA', calendar: { openAt: '2026-12-21T14:30:00Z', closeAt: '2026-12-21T21:00:00Z' },
    bars: [{ t: '2026-12-21T14:30:00Z', o: 99.5, h: 99.8, l: 99.4, c: 99.7, v: 10 }],
    prior: [{ t: '2026-12-18T14:30:00Z', o: 98, h: 99, l: 97.5, c: 98.8, v: 10 }], levels: { previousClose: 98.8 },
  }
  it('draws the three plan lines with short tags, dash classes, and the dashed path only when asked', () => {
    const { container, rerender } = render(<CandleChart chart={chart} plan={PLAN} showPath />)
    expect(screen.getByRole('img', { name: /Goal \$102.00, Buy if it hits \$100.00, Get out if it drops to \$99.00, and a dashed illustrative path/ })).toBeInTheDocument()
    const labels = [...container.querySelectorAll('.level-label')].map((n) => n.textContent)
    expect(labels).toEqual(['Goal $102.00', 'Buy $100.00', 'Out $99.00'])
    expect(container.querySelector('.level-goal')).not.toBeNull()
    expect(container.querySelector('.level-stop')).not.toBeNull()
    expect(container.querySelector('.expected-path')).not.toBeNull()
    rerender(<CandleChart chart={chart} plan={PLAN} showPath={false} />)
    expect(container.querySelector('.expected-path')).toBeNull()
  })
  it('says so when there are no prices', () => {
    render(<CandleChart chart={null} plan={PLAN} showPath />)
    expect(screen.getByText('No recorded prices for this day yet.')).toBeInTheDocument()
  })
})

describe('game plan rows', () => {
  it('lists ideas in window order and shows the planned trade in place of its idea', () => {
    const day = {
      risk: { riskPerTradeCents: 10000 },
      plan: { predictions: [
        { id: 'b', symbol: 'SPY', setupId: 'vwap_reclaim', windowStartAt: '2026-12-21T17:15:00Z', windowEndAt: '2026-12-21T19:30:00Z', rules: { entry: 600, stop: 599, goal: 602 } },
        { id: 'a', symbol: 'NVDA', setupId: 'orb', windowStartAt: '2026-12-21T14:35:00Z', windowEndAt: '2026-12-21T15:30:00Z', rules: { entry: 138.4, stop: 136.9, goal: 141.4 } },
      ] },
      events: [{ id: 'e1', kind: 'trade', state: 'watching', predictionId: 'a', current: { entryPrice: '138.4', stopPrice: '137.4', goalPrice: '141.4', windowStartAt: '2026-12-21T14:35:00Z', windowEndAt: '2026-12-21T15:30:00Z' } }],
    }
    const rows = gamePlanRows(day)
    expect(rows.map((r) => `${r.symbol} ${r.name} ${r.status}`)).toEqual(['NVDA Morning Breakout Watching', 'SPY Back Above Today’s Avg Price Idea'])
    expect(rows[0].sizing.sentence).toBe('Risk $100 to make $300 · 100 shares')
    expect(rows[1].sizing.sentence).toBe('Risk $100 to make $200 · 100 shares')
  })
})
