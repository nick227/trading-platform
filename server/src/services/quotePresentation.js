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
    ageMs, freshness: !verified ? 'unknown' : ageMs < 5000 ? 'live' : ageMs < 30_000 ? 'fresh' : 'stale',
    coverage: { price: row.last > 0, change: row.changePct != null, volume: row.volume != null },
  }
}
