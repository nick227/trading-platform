// Rational cents keep average cost exact without floating-point money arithmetic.
const fraction = (n, d = 1n) => {
  let a = n < 0n ? -n : n; let b = d
  while (b) [a, b] = [b, a % b]
  return { n: n / a, d: d / a }
}
const add = (a, b) => fraction(a.n * b.d + b.n * a.d, a.d * b.d)
const scale = (a, n, d = 1n) => fraction(a.n * n, a.d * d)
const integer = (value, name, min = 0) => {
  if (!Number.isSafeInteger(value) || value < min) throw new RangeError(`${name} must be a safe integer >= ${min}`)
  return BigInt(value)
}
const safeNumber = (value) => {
  const result = Number(value)
  if (!Number.isSafeInteger(result)) throw new RangeError('Report exceeds safe integer range')
  return result
}
// Nearest cent, ties away from zero, including losses.
const rounded = ({ n, d }) => safeNumber((n < 0n ? -1n : 1n) * ((2n * (n < 0n ? -n : n) + d) / (2n * d)))

/**
 * Pure report for one desk/session; callers supply all relevant fills.
 * plannedEvents: [{ id, origin, entryPriceCents? }]; no dollar/schema conversion.
 * Fills require positive whole-share qty, nonnegative integer priceCents,
 * eventId, symbol, buy/sell side and valid filledAt. Time ties retain input order.
 * Cost basis is per event AND symbol, matching separate desk idea positions.
 * Unplanned count counts active fills (including untracked sells), not events.
 * Sells close at most the available long quantity; excess is ignored. Sells with
 * no long quantity are "short — not tracked" rows and increment the count.
 * Superseded rows are excluded before validation and every calculation.
 * entrySlippageByEvent is keyed by event ID: actualPriceCents and slippageCents
 * are rounded cents (positive = worse buy); slippageBps uses the exact weighted
 * average, rounded to two decimals. Unplanned/missing/zero-price plans are omitted.
 * P&L is rounded once after summing exact realized cents. Inputs are not mutated.
 * Optional qtyScale (default 1) represents fixed-point quantity units (e.g. 1_000_000 for micro-shares),
 * keeping fractional-share basis, P&L, and open/closed checks exact with zero rounding threshold.
 */
export function buildReconciliationReport({
  plannedEvents = [], fills = [], brokerRealizedPnlCents = 0, brokerOpenSymbols = [], qtyScale = 1,
} = {}) {
  integer(brokerRealizedPnlCents, 'brokerRealizedPnlCents', -Number.MAX_SAFE_INTEGER)
  const scaleBig = integer(qtyScale, 'qtyScale', 1)
  const events = new Map(plannedEvents.map((event) => [event.id, event]))
  const ordered = fills.filter((fill) => fill.supersededById == null).map((fill) => {
    if (!fill.eventId || !fill.symbol || !['buy', 'sell'].includes(fill.side)) {
      throw new TypeError('Fill requires eventId, symbol and buy/sell side')
    }
    const at = fill.filledAt == null ? NaN : new Date(fill.filledAt).getTime()
    if (!Number.isFinite(at)) throw new TypeError('Fill requires valid filledAt')
    return { ...fill, at, quantity: integer(fill.qty, 'qty', 1), price: integer(fill.priceCents, 'priceCents') }
  }).sort((a, b) => a.at - b.at)
  const positions = new Map()
  const entries = new Map()
  const unplannedSymbols = new Set()
  let unplannedCount = 0; let shortNotTrackedCount = 0
  let realized = fraction(0n)
  for (const fill of ordered) {
    const event = events.get(fill.eventId)
    if (event?.origin === 'unplanned_broker') {
      unplannedCount += 1
      unplannedSymbols.add(fill.symbol)
    }
    const key = JSON.stringify([fill.eventId, fill.symbol])
    const position = positions.get(key) ?? { symbol: fill.symbol, qty: 0n, cost: fraction(0n) }
    const qty = fill.quantity
    if (fill.side === 'buy') {
      position.cost = add(position.cost, fraction(fill.price * qty, scaleBig))
      position.qty += qty
      const entry = entries.get(fill.eventId) ?? { qty: 0n, value: 0n }
      entry.qty += qty
      entry.value += fill.price * qty
      entries.set(fill.eventId, entry)
    } else if (position.qty > 0n) {
      const closed = qty < position.qty ? qty : position.qty
      const basis = scale(position.cost, closed, position.qty)
      realized = add(realized, add(fraction(fill.price * closed, scaleBig), scale(basis, -1n)))
      position.cost = add(position.cost, scale(basis, -1n))
      position.qty -= closed
    } else {
      shortNotTrackedCount += 1
    }
    positions.set(key, position)
  }
  const slippage = []
  for (const [eventId, entry] of entries) {
    const event = events.get(eventId)
    if (!event || event.origin === 'unplanned_broker' || event.entryPriceCents == null) continue
    const planned = integer(event.entryPriceCents, 'entryPriceCents')
    if (planned === 0n) continue
    const difference = fraction(entry.value - planned * entry.qty, entry.qty)
    slippage.push([eventId, {
      plannedPriceCents: event.entryPriceCents,
      actualPriceCents: rounded(fraction(entry.value, entry.qty)),
      slippageCents: rounded(difference),
      slippageBps: rounded(scale(difference, 1_000_000n, planned)) / 100,
    }])
  }
  const openSymbols = new Set([...positions.values()].filter((p) => p.qty > 0n).map((p) => p.symbol))
  const deskRealizedPnlCents = rounded(realized)
  const pnlDriftCents = safeNumber(BigInt(brokerRealizedPnlCents) - BigInt(deskRealizedPnlCents))
  return {
    deskRealizedPnlCents, pnlDriftCents, isExactMatch: Math.abs(pnlDriftCents) === 0,
    unplannedCount, unplannedSymbols: [...unplannedSymbols].sort(),
    entrySlippageByEvent: Object.fromEntries(slippage),
    untrackedBrokerPositions: [...new Set(brokerOpenSymbols)].filter((symbol) => !openSymbols.has(symbol)).sort(),
    shortNotTrackedCount,
  }
}
