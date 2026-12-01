import { describe, it, expect, vi } from 'vitest'
vi.mock('../../../worker/src/db/prisma.js', () => ({ default: {} }))
import { createQuoteSync } from '../../../worker/src/market/quoteSync.js'
import { priceCache } from '../../../worker/src/market/priceCache.js'
import { presentQuote } from '../../src/services/quotePresentation.js'
function harness() {
  const rows = new Map(); let fail = false
  const db = { $transaction: vi.fn(async fn => {
    if (fail) throw new Error('offline')
    return fn({ liveQuote: {
      createMany: async ({ data }) => { for (const row of data) if (!rows.has(row.ticker)) rows.set(row.ticker, row) },
      updateMany: async ({ where, data }) => {
        const row = rows.get(where.ticker)
        if (!row.observedAt || row.observedAt < data.observedAt) rows.set(where.ticker, { ...row, ...data })
      },
    } })
  }) }
  const quotes = new Map()
  return { db, quotes, rows, cache: { tickers: () => [...quotes.keys()], get: t => quotes.get(t) }, setFail: v => { fail = v } }
}
const quote = (observedAt = Date.now() - 1000) => ({ last: 123, observedAt, receivedAt: Date.now(), source: 'alpaca', feed: 'iex' })
describe('persistent observations', () => {
  it('writes once, retains provider time and unknown fields, retries failures', async () => {
    const h = harness(); const sync = createQuoteSync(h)
    h.quotes.set('AAPL', quote()); h.setFail(true)
    await sync.tick(); expect(h.rows.size).toBe(0)
    h.setFail(false); await sync.tick(); await sync.tick()
    expect(h.db.$transaction).toHaveBeenCalledTimes(2)
    const row = h.rows.get('AAPL')
    expect(+row.updatedAt).toBe(h.quotes.get('AAPL').observedAt)
    expect(row.volume).toBeNull(); expect(row.changePct).toBeNull()
  })
  it('does not regress after restart or persist replay data', async () => {
    const h = harness(); const q = quote(); h.quotes.set('AAPL', q)
    await createQuoteSync(h).tick()
    h.quotes.set('AAPL', { ...q, observedAt: q.observedAt - 1000, last: 99 })
    h.quotes.set('REPLAY', { ...q, source: 'simulation' })
    await createQuoteSync(h).tick()
    expect(h.rows.get('AAPL').last).toBe(123); expect(h.rows.has('REPLAY')).toBe(false)
  })
  it('serializes flushes and leaves ticks received during writes pending', async () => {
    const h = harness(); const q = quote(); h.quotes.set('AAPL', q)
    const original = h.db.$transaction
    h.db.$transaction = vi.fn(async fn => { h.quotes.set('AAPL', { ...q, observedAt: q.observedAt + 1, last: 124 }); return original(fn) })
    const sync = createQuoteSync(h)
    await Promise.all([sync.tick(), sync.tick()]); await sync.tick()
    expect(h.rows.get('AAPL').last).toBe(124)
  })
  it('never calls ask the last trade or refreshes trade age on quote arrival', () => {
    const observedAt = Date.now() - 10000
    priceCache.set('TEST', { last: 10, observedAt, source: 'alpaca' })
    priceCache.set('TEST', { ask: 12, observedAt: Date.now(), source: 'alpaca' })
    expect(priceCache.get('TEST').last).toBe(10)
    expect(priceCache.get('TEST').updatedAt).toBe(observedAt)
    expect(priceCache.isStale('TEST')).toBe(true)
  })
  it('marks legacy rows unknown and old trade observations stale', () => {
    expect(presentQuote({ last: 10, updatedAt: new Date() }).freshness).toBe('unknown')
    expect(presentQuote({ last: 10, observedAt: new Date(Date.now() - 86400000) }).freshness).toBe('stale')
    const now = Date.now()
    expect(presentQuote({ last: 10, observedAt: new Date(now - 1000), priceKind: 'trade' }, now).freshness).toBe('live')
    expect(presentQuote({ last: 10, observedAt: new Date(now - 10_000), priceKind: 'trade' }, now).freshness).toBe('fresh')
    expect(presentQuote({ last: 10, observedAt: new Date(now - 31_000), priceKind: 'bar_close' }, now).freshness).toBe('stale')
  })
  it('keeps the latest completed daily close fresh across nights, weekends, and early closes', () => {
    const daily = (session, priceKind = '1d_close') => ({ last: 732.92, observedAt: `${session}T00:00:00Z`, priceKind })
    const tuesdayMorning = new Date('2026-12-01T12:00:00Z')
    expect(presentQuote(daily('2026-11-30'), tuesdayMorning).freshness).toBe('fresh')
    expect(presentQuote(daily('2026-11-28', 'daily_close'), tuesdayMorning).freshness).toBe('stale')
    const sunday = new Date('2026-11-29T19:00:00Z')
    expect(presentQuote(daily('2026-11-27'), sunday).freshness).toBe('fresh')
    const blackFridayOpen = new Date('2026-11-27T17:30:00Z')
    expect(presentQuote(daily('2026-11-25'), blackFridayOpen).freshness).toBe('fresh')
    const blackFridayClosed = new Date('2026-11-27T19:00:00Z')
    expect(presentQuote(daily('2026-11-25'), blackFridayClosed).freshness).toBe('stale')
    expect(presentQuote(daily('2026-11-27', 'daily_close'), blackFridayClosed).freshness).toBe('fresh')
  })
})
