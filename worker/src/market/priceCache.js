// Execution cache. Live persistence requires an explicit provider timestamp and source.
const cache = new Map()
const STALE_AFTER_MS = 5_000
const positive = value => Number.isFinite(value) && value > 0
export const priceCache = {
  set(ticker, quote) {
    const previous = cache.get(ticker)
    const receivedAt = Date.now()
    const observedAt = quote.observedAt == null ? receivedAt : new Date(quote.observedAt).getTime()
    if (!Number.isFinite(observedAt) || observedAt > receivedAt) return
    if (previous && observedAt < previous.updatedAt) return
    const last = quote.last
    // A bid/ask update is not a new observation of the last trade.
    const hasLast = positive(last)
    cache.set(ticker, {
      ...previous,
      bid: positive(quote.bid ?? quote.bp) ? (quote.bid ?? quote.bp) : previous?.bid ?? null,
      ask: positive(quote.ask ?? quote.ap) ? (quote.ask ?? quote.ap) : previous?.ask ?? null,
      last: hasLast ? last : previous?.last ?? null,
      updatedAt: hasLast ? observedAt : previous?.updatedAt ?? 0,
      observedAt: hasLast ? (quote.observedAt == null ? null : observedAt) : previous?.observedAt ?? null,
      receivedAt: hasLast ? receivedAt : previous?.receivedAt ?? receivedAt,
      source: hasLast ? quote.source ?? 'simulation' : previous?.source ?? null,
      feed: hasLast ? quote.feed ?? null : previous?.feed ?? null,
      priceKind: hasLast ? quote.priceKind ?? 'trade' : previous?.priceKind ?? null,
      changePct: hasLast ? quote.changePct ?? null : previous?.changePct ?? null,
      volume: hasLast ? quote.volume ?? null : previous?.volume ?? null,
    })
  },
  get(ticker) { return cache.get(ticker) ?? null },
  isStale(ticker, maxAgeMs = STALE_AFTER_MS) { return !this.getIfFresh(ticker, maxAgeMs) },
  getIfFresh(ticker, maxAgeMs = STALE_AFTER_MS) {
    const entry = cache.get(ticker)
    return entry && positive(entry.last) && Date.now() - entry.updatedAt <= maxAgeMs ? entry : null
  },
  updateLast(ticker, last, metadata = {}) { this.set(ticker, { last, ...metadata }) },
  tickers() { return [...cache.keys()] },
  clear() { cache.clear() }
}
