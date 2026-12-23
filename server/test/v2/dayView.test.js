import { describe, it, expect } from 'vitest'
import { loadDay, loadMonth, parseSession, riskBudget, RISK_DEFAULTS } from '../../src/v2/dayView.js'

function fakePrisma({ feed = [], profile = null, day = null, events = [], predictions = [], states = [] } = {}) {
  return {
    instrument: { findMany: async () => ['SPY', 'QQQ'].map((symbol, i) => ({ symbol, displayOrder: i })) },
    marketFeedState: { findMany: async () => feed },
    setupPrediction: { findMany: async () => predictions, groupBy: async () => [{ session: '2026-12-21', _count: { _all: 4 } }] },
    calendarEvent: {
      findMany: async () => events, count: async () => 0,
      groupBy: async () => [{ session: '2026-12-21', kind: 'trade', _count: { _all: 2 } }, { session: '2026-12-21', kind: 'idea', _count: { _all: 5 } }],
    },
    alertFire: { findMany: async () => [] }, tradeFill: { findMany: async () => [], count: async () => 0 }, intradayBar: { findMany: async () => [] },
    riskProfile: { findUnique: async () => profile },
    userWatchlistItem: { findMany: async () => [] },
    symbolBackfillStatus: { findMany: async () => [] },
    riskDayState: { findUnique: async () => day, findMany: async () => states },
  }
}

const OPEN_MON = new Date('2026-12-21T15:00:00Z') // 9:00 AM CT Monday

describe('parseSession', () => {
  it('defaults to today in New York and rejects bad input', () => {
    expect(parseSession(undefined, new Date('2026-12-21T03:00:00Z'))).toBe('2026-12-20')
    expect(() => parseSession('12/21/2026')).toThrow(/YYYY-MM-DD/)
    expect(() => parseSession('2031-01-02')).toThrow(/2020/)
  })
})

describe('riskBudget', () => {
  it('uses the locked defaults when no profile exists and no trades yet', () => {
    expect(riskBudget(null, null)).toMatchObject({ lossBudgetLeftCents: 25_000, tradesLeft: 3, locked: false, usingDefaults: true,
      riskPerTradeCents: RISK_DEFAULTS.riskPerTradeCents })
  })
  it('subtracts realized losses and trades, never below zero', () => {
    expect(riskBudget(null, { realizedPnlCents: -10_000, tradesTaken: 1 })).toMatchObject({ lossBudgetLeftCents: 15_000, tradesLeft: 2 })
    expect(riskBudget(null, { realizedPnlCents: 30_000, tradesTaken: 1 })).toMatchObject({ lossBudgetLeftCents: 25_000 })
    expect(riskBudget(null, { realizedPnlCents: -40_000, tradesTaken: 5, lockedAt: new Date(), lockReason: 'daily_loss' }))
      .toMatchObject({ lossBudgetLeftCents: 0, tradesLeft: 0, locked: true, lockReason: 'daily_loss' })
  })
})

describe('loadDay', () => {
  it('reports an honest empty day: no plan, NO_FEED for symbols never observed', async () => {
    const d = await loadDay(fakePrisma(), { userId: 'u1', session: '2026-12-21', now: OPEN_MON })
    expect(d.calendar).toEqual({ openAt: '2026-12-21T14:30:00.000Z', closeAt: '2026-12-21T21:00:00.000Z', earlyClose: false })
    expect(d.marketOpen).toBe(true)
    expect(d.plan).toEqual({ published: false, predictions: [] })
    expect(d.feed.overall).toBe('NO_FEED')
    expect(d.feed.symbols.slice(0, 2)).toEqual([
      { symbol: 'SPY', state: 'NO_FEED', ageMs: null, lastPrice: null, lastObservedAt: null, tier: 'core', slot: 'none', radar: false, pastDays: 'full', backfill: 'ready', earningsChecked: true },
      { symbol: 'QQQ', state: 'NO_FEED', ageMs: null, lastPrice: null, lastObservedAt: null, tier: 'core', slot: 'none', radar: false, pastDays: 'full', backfill: 'ready', earningsChecked: true }])
  })

  it('classifies observed symbols and flattens the current block version', async () => {
    const feed = [{ symbol: 'SPY', lastPrice: '600.12', lastObservedAt: new Date(OPEN_MON - 2000), streamConnected: true }]
    const events = [{ id: 'e1', kind: 'idea', versions: [{ version: 2, mode: 'watching' }] }]
    const d = await loadDay(fakePrisma({ feed, events }), { userId: 'u1', session: '2026-12-21', now: OPEN_MON })
    expect(d.feed.symbols[0]).toMatchObject({ symbol: 'SPY', state: 'LIVE', lastPrice: 600.12, ageMs: 2000 })
    expect(d.events).toEqual([{ id: 'e1', kind: 'idea', current: { version: 2, mode: 'watching' }, alerts: [], fills: [], shortUntracked: false, brokerPosition: null }])
  })

  it('knows weekends and half-days from the pinned calendar', async () => {
    expect((await loadDay(fakePrisma(), { userId: 'u1', session: '2026-12-20', now: OPEN_MON })).calendar).toBeNull()
    const half = await loadDay(fakePrisma(), { userId: 'u1', session: '2026-11-27', now: OPEN_MON })
    expect(half.calendar).toMatchObject({ earlyClose: true, closeAt: '2026-11-27T18:00:00.000Z' })
    expect(half.marketOpen).toBe(false)
  })
})

describe('loadMonth', () => {
  it('marks sessions, holidays and counts per day', async () => {
    const states = [{ session: '2026-12-21', realizedPnlCents: -5000, lockedAt: null }]
    const m = await loadMonth(fakePrisma({ states }), { userId: 'u1', month: '2026-12', now: OPEN_MON })
    expect(m.days).toHaveLength(31)
    const by = Object.fromEntries(m.days.map((d) => [d.date, d]))
    expect(by['2026-12-25'].isSession).toBe(false)  // Christmas
    expect(by['2026-12-24'].earlyClose).toBe(true)
    expect(by['2026-12-21']).toMatchObject({ isToday: true, ideas: 4, trades: 2, realizedPnlCents: -5000 })
    expect(by['2026-12-22']).toMatchObject({ isPast: false, ideas: 0, trades: 0, realizedPnlCents: null })
    await expect(loadMonth(fakePrisma(), { userId: 'u1', month: '2026-13' })).rejects.toThrow(/outside/)
  })
})
