/**
 * The action rules for "Your moves today". One place, so they are easy to change.
 * Inputs are engine outputs only: research-context v1.2 (5-session ranges, today's move in usual-move units)
 * and portfolio risk v1 (each holding's share of value and of risk).
 *
 * Order when several apply: Wait > Stop > Trim > Size (watchlist) / Hold.
 */
export const RULES = {
  waitAtMoveX: 2.5, // today's move, in multiples of the stock's usual daily move
  trimAtRiskRatio: 1.5, // share of portfolio risk ÷ share of portfolio value (the engine's own flag)
}

export const money = (x) => `$${x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const pct = (x) => `${Math.round(x * 100)}%`

/** |today's move| in usual-move units (research-context baseRates.state.move1), or null. */
export function moveX(context) {
  const v = context?.baseRates?.state?.move1?.value
  return typeof v === 'number' ? Math.abs(v) : null
}

export function weekRange(context) {
  const h = context?.priceRange?.horizons?.['5']
  const close = context?.priceRange?.close
  return h && typeof close === 'number' ? { close, ...h } : null
}

/** A stop just below the 80% weekly range: rounded down to $0.50 (price ≥ $100) or $0.05. */
export function stopBelowRange(range) {
  const step = range.close >= 100 ? 0.5 : 0.05
  return Math.round(Math.floor(range.lower80 / step) * step * 100) / 100
}

/** Most shares whose loss, if the stop is hit, stays within the weekly loss budget. */
export function maxShares(budget, range, stop = stopBelowRange(range)) {
  const perShare = range.close - stop
  return perShare > 0 && budget > 0 ? Math.floor(budget / perShare) : 0
}

/** Check a stock: max shares, stop level, today's move. Null without a range. */
export function checkStock(context, budget) {
  const range = weekRange(context)
  if (!range) return null
  const stop = stopBelowRange(range)
  const x = moveX(context)
  return { range, stop, shares: maxShares(budget, range, stop), moveX: x, unusual: x != null && x >= RULES.waitAtMoveX }
}

/** One row: { ticker, action, number, reason }. Null when the engine has no range for the ticker. */
export function decide({ ticker, held, stop }, context, contribution, budget) {
  const range = weekRange(context)
  if (!range) return null
  const x = moveX(context)
  if (x != null && x >= RULES.waitAtMoveX) {
    return { ticker, action: 'Wait', number: `${x.toFixed(1)}×`, reason: `Today moved ${x.toFixed(1)}× usual` }
  }
  if (held && typeof stop === 'number' && stop >= range.lower50 && stop <= range.upper50) {
    return { ticker, action: 'Stop', number: money(stopBelowRange(range)), reason: `${money(stop)} stop inside 50% range` }
  }
  if (held && contribution && contribution.riskShare > RULES.trimAtRiskRatio * contribution.valueShare) {
    return { ticker, action: 'Trim', number: `${pct(contribution.riskShare)} risk`,
      reason: `${pct(contribution.valueShare)} of money, ${pct(contribution.riskShare)} of risk` }
  }
  if (!held) {
    return { ticker, action: 'Size', number: `≤ ${maxShares(budget, range)} sh`, reason: `$${budget} weekly loss budget` }
  }
  return { ticker, action: 'Hold', number: x != null ? `${x.toFixed(1)}×` : '—', reason: 'No rule triggered' }
}

/** All rows: holdings first, then watchlist. */
export function todaysMoves(today) {
  const contributions = Object.fromEntries(
    (today.portfolioRisk?.details?.portfolio?.riskContribution ?? []).map((c) => [c.ticker, c]))
  const budget = today.weeklyLossBudget
  return [
    ...today.holdings.map((h) => decide({ ...h, held: true }, today.contexts[h.ticker], contributions[h.ticker], budget)),
    ...today.watchlist.map((t) => decide({ ticker: t, held: false }, today.contexts[t], null, budget)),
  ].filter(Boolean)
}

/** Portfolio risk: bad-week dollars (80% range lower bound) and the holding driving most of the risk. */
export function portfolioRisk(risk) {
  const lower = risk?.page?.normalWeek?.lowerDollars
  if (typeof lower !== 'number') return null
  const top = [...(risk?.details?.portfolio?.riskContribution ?? [])].sort((a, b) => b.riskShare - a.riskShare)[0]
  return { badWeek: lower, driver: top ? { ticker: top.ticker, riskShare: top.riskShare } : null }
}
