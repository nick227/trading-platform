import { getExpectedCompletedExchangeSession } from '../utils/marketCalendar.js'

const LIVE_MS = 5_000
const QUOTE_MS = 30_000

// Daily bars are stored on the session date. Their currency is the completed
// exchange session, not the number of seconds since that timestamp.
function freshnessFor(row, observed, ageMs, now) {
  if (row.priceKind === '1d_close' || row.priceKind === 'daily_close') {
    const session = new Date(observed).toISOString().slice(0, 10)
    const expected = getExpectedCompletedExchangeSession(new Date(now))
    return session < expected ? 'stale' : 'fresh'
  }
  if (ageMs < LIVE_MS) return 'live'
  if (ageMs < QUOTE_MS) return 'fresh'
  return 'stale'
}

// Freshness describes the observation, never the database read/write time.
export function presentQuote(row, now = Date.now()) {
  const observed = row.observedAt == null ? null : new Date(row.observedAt).getTime()
  const verified = Number.isFinite(observed) && observed <= now
  const ageMs = verified ? now - observed : null
  return {
    symbol: row.ticker, price: row.last, bid: row.bid, ask: row.ask,
    change: row.changePct ?? null, volume: row.volume == null ? null : Number(row.volume),
    updatedAt: verified ? new Date(observed).toISOString() : null,
    observedAt: verified ? new Date(observed).toISOString() : null,
    receivedAt: row.receivedAt ?? null, persistedAt: row.persistedAt ?? null,
    source: row.source, feed: row.feed, priceKind: row.priceKind ?? 'unknown',
    ageMs, freshness: verified ? freshnessFor(row, observed, ageMs, now) : 'unknown',
    coverage: { price: row.last > 0, change: row.changePct != null, volume: row.volume != null },
  }
}
