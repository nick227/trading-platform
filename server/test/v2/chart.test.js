import { describe, it, expect, vi } from 'vitest'
import { previousSession, sessionLevels, loadChart, typicalDailyRange, fiveSessionMoves, pastFiveSessionMoves } from '../../src/v2/chart.js'

function barsPrisma(rows = []) {
  return {
    rows,
    intradayBar: {
      findMany: async ({ where }) => rows.filter((r) => r.symbol === where.symbol && r.session === where.session).sort((a, b) => a.ts - b.ts),
      createMany: async ({ data }) => { rows.push(...data); return { count: data.length } },
    },
  }
}
const minute = (session, hhmm, o, h, l, c, v = 100) => ({ t: `${session}T${hhmm}:00Z`, o, h, l, c, v })

describe('chart data', () => {
  it('finds the previous trading session across weekends and holidays', () => {
    expect(previousSession('2026-12-21')).toBe('2026-12-18')
    expect(previousSession('2026-12-28')).toBe('2026-12-24')
  })

  it('computes VWAP, the opening range and the session range', () => {
    const bars = [
      { t: '2026-12-18T14:30:00Z', o: 10, h: 11, l: 9, c: 10, v: 100 },
      { t: '2026-12-18T14:31:00Z', o: 10, h: 13, l: 10, c: 13, v: 300 },
      { t: '2026-12-18T14:40:00Z', o: 13, h: 14, l: 12, c: 12, v: 100 },
    ]
    const lv = sessionLevels(bars)
    expect(lv).toMatchObject({ high: 14, low: 9, close: 12, openingRange: { high: 13, low: 9 } })
    expect(lv.vwap.map((x) => x.p)).toEqual([10, 11.5, 11.7333])
  })

  it('fetches a finished previous session once, caches it as SIP, and keeps regular hours only', async () => {
    const db = barsPrisma()
    const fetchBars = vi.fn(async ({ start, timeframe }) => timeframe === '1Day' ? [] : [
      { ...minute('2026-12-18', '14:29', 1, 1, 1, 1), t: '2026-12-18T14:29:00Z' }, // pre-open: dropped
      minute('2026-12-18', '14:30', 100, 102, 99, 101),
      minute('2026-12-18', '20:59', 101, 105, 100, 104),
    ].map((b) => ({ ...b, start })))
    const now = new Date('2026-12-21T12:00:00Z')
    const a = await loadChart(db, { symbol: 'NVDA', session: '2026-12-21', now, fetchBars })
    expect(fetchBars.mock.calls.filter(([a]) => (a.timeframe ?? '1Min') === '1Min')).toHaveLength(1) // today has not happened yet: only the previous session is fetched
    expect(a.prior.map((b) => b.t)).toEqual(['2026-12-18T14:30:00.000Z', '2026-12-18T20:59:00.000Z'])
    expect(a.levels).toMatchObject({ previousHigh: 105, previousLow: 99, previousClose: 104 })
    expect(a.bars).toEqual([])
    expect(db.rows.every((r) => r.feed === 'sip')).toBe(true)
    await loadChart(db, { symbol: 'NVDA', session: '2026-12-21', now, fetchBars })
    expect(fetchBars.mock.calls.filter(([a]) => (a.timeframe ?? '1Min') === '1Min')).toHaveLength(1)
  })

  it('uses live IEX bars for today and never fetches an unfinished session', async () => {
    const db = barsPrisma([
      { symbol: 'NVDA', feed: 'iex', session: '2026-12-21', ts: new Date('2026-12-21T14:30:00Z'), open: 1, high: 2, low: 1, close: 2, volume: 10n },
      { symbol: 'NVDA', feed: 'sip', session: '2026-12-18', ts: new Date('2026-12-18T15:00:00Z'), open: 1, high: 3, low: 1, close: 2, volume: 10n },
    ])
    const fetchBars = vi.fn(async () => [])
    const c = await loadChart(db, { symbol: 'NVDA', session: '2026-12-21', now: new Date('2026-12-21T14:40:00Z'), fetchBars })
    expect(c.feed).toBe('iex')
    expect(c.bars).toHaveLength(1)
    expect(c.levels.openingRange).toEqual({ high: 2, low: 1 })
    expect(fetchBars.mock.calls.filter(([a]) => (a.timeframe ?? '1Min') === '1Min')).toHaveLength(0)
  })

  it('measures the typical daily move from the 20 sessions before the day, once', async () => {
    const days = Array.from({ length: 25 }, (_, i) => ({ t: new Date(Date.UTC(2026, 10, 10 + i)).toISOString(), h: 100 + (i % 2), l: 96, c: 98 }))
    const fetchBars = vi.fn(async ({ timeframe }) => (timeframe === '1Day' ? days : []))
    const r = await typicalDailyRange({ symbol: 'AMD', session: '2026-12-21', fetchBars })
    expect(r).toMatchObject({ typicalRange: 4.5, typicalSessions: 20 })
    expect(r.fiveDay).toMatchObject({ high: 101, low: 96 })
    expect(r.fiveDay.sessions.map((b) => b.d)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'])
    await typicalDailyRange({ symbol: 'AMD', session: '2026-12-21', fetchBars })
    expect(fetchBars).toHaveBeenCalledTimes(1)
  })

  it('rejects malformed symbols (the route rejects unknown ones)', async () => {
    await expect(loadChart(barsPrisma(), { symbol: 'NOT A STOCK', session: '2026-12-21' })).rejects.toMatchObject({ statusCode: 400 })
  })
})

describe('past 5-session moves (measured history)', () => {
  const series = (n, f) => Array.from({ length: n }, (_, i) => ({ d: `2026-01-${String(i).padStart(3, '0')}`, c: f(i) }))
  it('measures every overlapping 5-session window', () => {
    const m = fiveSessionMoves(series(100, (i) => 100 * (1 + (i % 2 ? 0.01 : -0.01))))
    expect(m.windows).toBe(95)
    expect(m.independent_windows).toBe(19)
    expect(m.within_80pct_of_windows).toBeCloseTo(0.0202, 3)
    expect(m.last_close).toBe(101)
  })
  it('refuses a short history', () => {
    expect(fiveSessionMoves(series(40, () => 100))).toBeNull()
  })
  it('uses closes through the given session only, the last 255', async () => {
    const bars = Array.from({ length: 300 }, (_, i) => ({ t: new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString(), c: 100 + i }))
    const fetchBars = vi.fn(async () => bars)
    const m = await pastFiveSessionMoves({ symbol: 'SPY', through: '2026-10-20', fetchBars })
    expect(fetchBars.mock.calls[0][0]).toMatchObject({ symbol: 'SPY', timeframe: '1Day' })
    expect(m.last_session).toBe('2026-10-20')
    expect(m.windows).toBe(250)
  })
})

describe('L3 backdrop', () => {
  it('gives SPY/QQQ/IWM the previous close and the close five sessions back, from daily bars', async () => {
    const { loadBackdrop } = await import('../../src/v2/chart.js')
    const days = Array.from({ length: 25 }, (_, i) => ({ t: new Date(Date.UTC(2026, 10, 20 + i)).toISOString(), h: 101 + i, l: 99 + i, c: 100 + i }))
    const fetchBars = async ({ timeframe }) => (timeframe === '1Day' ? days : [])
    const r = await loadBackdrop({ session: '2026-12-30', fetchBars })
    expect(r.symbols.map((s) => s.symbol)).toEqual(['SPY', 'QQQ', 'IWM'])
    expect(r.symbols[0]).toMatchObject({ previousClose: 124, previousSession: '2026-12-14', fiveDayAgoClose: 120, fiveDayFrom: '2026-12-10', fiveDayHigh: 125, fiveDayLow: 119 })
  })
})
