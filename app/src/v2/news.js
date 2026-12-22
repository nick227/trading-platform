// News helpers (L3): which tickers are scheduled today, and the earnings list. Pure.

export const EARNINGS_AHEAD_DAYS = 14
export const EARNINGS_BEHIND_DAYS = 3

/** Today's scheduled blocks by ticker: the most active state and its event id (for Ask AI context). */
export function scheduledByTicker(day) {
  const rank = { in_trade: 0, watching: 1, planned: 2 }
  const out = new Map()
  if (!day || day.session !== day.today) return out
  for (const e of day.events ?? []) {
    if (!(e.state in rank)) continue
    const prev = out.get(e.symbol)
    if (!prev || rank[e.state] < rank[prev.state]) out.set(e.symbol, { state: e.state, eventId: e.id })
  }
  return out
}

/** Earnings within the next 14 days (and the last 3), soonest first, with days away. null = couldn't check. */
export function earningsList(day) {
  if (!day?.earnings) return null
  const base = Date.parse(`${day.session}T12:00:00Z`)
  return (day.earnings.items ?? [])
    .map((i) => ({ ...i, days: Math.round((Date.parse(`${i.date}T12:00:00Z`) - base) / 86_400_000) }))
    .filter((i) => i.days >= -EARNINGS_BEHIND_DAYS && i.days <= EARNINGS_AHEAD_DAYS)
    .sort((a, b) => a.days - b.days || a.symbol.localeCompare(b.symbol))
}

