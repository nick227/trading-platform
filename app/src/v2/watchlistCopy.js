// L7: one plain line per watchlist ticker saying what the desk can do for it. Pure.
export const TICKER_RE = /^[A-Z]{1,5}(\.[A-Z]{1,2})?$/

/**
 * One plain line per added stock: what the desk can show for it. Suggested trades only cover the core stocks,
 * so an added stock is for your own trades; the line says whether its price history is ready.
 */
export function capabilityLine(c) {
  if (!c) return 'Checking…'
  if (c.tier === 'core') return 'Suggested trades every morning'
  if (c.backfill === 'failed') return 'Price history didn’t load. Remove it and add it again to retry.'
  if (c.backfill === 'queued' || c.backfill === 'warming') return `Loading price history… ${c.pastDaysProgressPct ?? 0}%`
  return 'Your own trades · chart in Live'
}

export const isLoading = (c) => c && (c.backfill === 'queued' || c.backfill === 'warming')
