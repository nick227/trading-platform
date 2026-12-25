import { describe, it, expect } from 'vitest'
import { aggregate } from '../candles.js'
import { gamePlanRows } from '../gamePlan.js'

const PLAN = { setupId: 'orb', entry: 100, stop: 99, goal: 102, windowStartAt: '2026-12-21T14:35:00Z', windowEndAt: '2026-12-21T15:30:00Z' }

describe('candles', () => {
  it('aggregates minute bars into 5-minute candles', () => {
    const bars = [0, 1, 2, 5].map((m) => ({ t: new Date(Date.UTC(2026, 11, 21, 14, 30 + m)).toISOString(), o: m, h: m + 1, l: m - 1, c: m + 0.5, v: 10 }))
    expect(aggregate(bars, 5)).toEqual([
      { t: '2026-12-21T14:30:00.000Z', o: 0, h: 3, l: -1, c: 2.5, v: 30 },
      { t: '2026-12-21T14:35:00.000Z', o: 5, h: 6, l: 4, c: 5.5, v: 10 },
    ])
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
