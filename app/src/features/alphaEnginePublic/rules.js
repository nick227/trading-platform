/**
 * Action rules for "My stocks". One place, so they are easy to change.
 * Inputs are engine outputs only: research-context v1.2 (5-session ranges, today's move in average-move units)
 * and portfolio risk v1 (each holding's share of value and of risk).
 *
 *   Wait  today's move is at least 2.5× the stock's average daily move
 *   Trim  the holding's share of portfolio risk is more than 1.5× its share of portfolio value
 *   Hold  neither
 * Wait is checked first. Every row also gets a stop price below the 80% weekly range.
 */
export const RULES = {
  waitAtMoveX: 2.5,
  trimAtRiskRatio: 1.5,
}

export const money = (x) => `$${Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const dollars = (x) => `${x < 0 ? '−' : ''}$${Math.abs(Math.round(x)).toLocaleString('en-US')}`
export const pct = (x, d = 0) => `${(x * 100).toFixed(d)}%`

/** |today's move| in average-daily-move units (baseRates.state.move1), or null. */
export function moveX(context) {
  const v = context?.baseRates?.state?.move1?.value
  return typeof v === 'number' ? Math.abs(v) : null
}

/** Signed today's move in average-move units, or null. */
export function moveSigned(context) {
  const v = context?.baseRates?.state?.move1?.value
  return typeof v === 'number' ? v : null
}

export function range(context, horizon = '5') {
  const h = context?.priceRange?.horizons?.[horizon]
  const close = context?.priceRange?.close
  return h && typeof close === 'number' ? { close, ...h } : null
}

/** A stop just below the 80% weekly range: rounded down to $0.50 (price ≥ $100) or $0.05. */
export function stopBelowRange(r) {
  const step = r.close >= 100 ? 0.5 : 0.05
  return Math.round(Math.floor(r.lower80 / step) * step * 100) / 100
}

/** Most shares whose loss, if the stop is hit, stays within the budget. */
export function maxShares(budget, r, stop = stopBelowRange(r)) {
  const perShare = r.close - stop
  return perShare > 0 && budget > 0 ? Math.floor(budget / perShare) : 0
}

/** Stock lookup: position size from a loss budget. Null without a weekly range. */
export function sizePosition(context, budget) {
  const r = range(context)
  if (!r) return null
  const stop = stopBelowRange(r)
  const shares = maxShares(budget, r, stop)
  const x = moveX(context)
  return { range: r, stop, shares, cost: shares * r.close, lossAtStop: shares * (r.close - stop), moveX: x,
    unusual: x != null && x >= RULES.waitAtMoveX }
}

/** One row per holding the engine covers; uncovered holdings are listed separately. */
export function holdingRows(my) {
  const contributions = Object.fromEntries(
    (my?.portfolioRisk?.details?.portfolio?.riskContribution ?? []).map((c) => [c.ticker, c]))
  const rows = []
  const uncovered = []
  for (const h of my?.holdings ?? []) {
    const ctx = my.contexts?.[h.ticker]
    const r = range(ctx)
    if (!r) { uncovered.push(h.ticker); continue }
    const stop = stopBelowRange(r)
    const x = moveX(ctx)
    const c = contributions[h.ticker] ?? null
    let action = 'Hold'
    let why = 'No rule triggered'
    if (x != null && x >= RULES.waitAtMoveX) {
      action = 'Wait'; why = `Today moved ${x.toFixed(1)}× average`
    } else if (c && c.riskShare > RULES.trimAtRiskRatio * c.valueShare) {
      action = 'Trim'; why = `${pct(c.valueShare)} of value, ${pct(c.riskShare)} of risk`
    }
    rows.push({ ticker: h.ticker, shares: h.shares, close: r.close, lower80: r.lower80, upper80: r.upper80, stop,
      lossAtStop: h.shares * (r.close - stop), move: moveSigned(ctx), valueShare: c?.valueShare ?? null,
      riskShare: c?.riskShare ?? null, action, why })
  }
  return { rows, uncovered }
}

/** Portfolio numbers from portfolio risk v1. Null without a portfolio range. */
export function portfolioSummary(risk) {
  const nw = risk?.page?.normalWeek
  if (typeof nw?.lowerDollars !== 'number') return null
  const top = [...(risk?.details?.portfolio?.riskContribution ?? [])].sort((a, b) => b.riskShare - a.riskShare)[0] ?? null
  return { badWeek: nw.lowerDollars, goodWeek: nw.upperDollars, halfWidthPct: nw.halfWidthPct, top,
    coverage: risk?.details?.reliability?.portfolioRanges?.coverage80 ?? null }
}
