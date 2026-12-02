/**
 * Numbers for /alpha-engine, from engine outputs only:
 * research-context v1.2 (weekly ranges) and portfolio risk v1 (value/risk shares, unusual-move flag).
 *
 *   Wait            the engine flags today's move as unusual: outside the stock's 80% daily band
 *   Risk ÷ value    a holding's share of portfolio risk divided by its share of value; flagged above 1.5×
 *   Stop price      just below the 80% weekly range: about 1 week in 10 ends below it
 */
export const RULES = { riskRatioFlag: 1.5 }

export const money = (x) => `$${Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const dollars = (x) => `${x < 0 ? '−' : ''}$${Math.abs(Math.round(x)).toLocaleString('en-US')}`
export const pct = (x, d = 0) => `${(x * 100).toFixed(d)}%`
export const signedPct = (x, d = 1) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(d)}%`

export function range(context, horizon = '5') {
  const h = context?.priceRange?.horizons?.[horizon]
  const close = context?.priceRange?.close
  return h && typeof close === 'number' && typeof h.lower80 === 'number' ? { close, ...h } : null
}

/** Just below the 80% weekly range: rounded down to $0.50 (price ≥ $100) or $0.05. */
export function stopBelowRange(r) {
  const step = r.close >= 100 ? 0.5 : 0.05
  return Math.round(Math.floor(r.lower80 / step) * step * 100) / 100
}

/** Most shares whose loss, if the stop is hit, stays within the limit. */
export function maxShares(limit, r, stop = stopBelowRange(r)) {
  const perShare = r.close - stop
  return perShare > 0 && limit > 0 ? Math.floor(limit / perShare) : 0
}

/** Stock lookup. Null without a weekly range. */
export function sizePosition(context, limit) {
  const r = range(context)
  if (!r) return null
  const stop = stopBelowRange(r)
  const shares = maxShares(limit, r, stop)
  return { range: r, stop, shares, cost: shares * r.close, perShare: r.close - stop, lossIfStopHit: shares * (r.close - stop),
    today: context.unusualMove ?? null }
}

/** One row per holding with a weekly range; the rest are listed apart. */
export function holdingRows(my) {
  const risk = my?.portfolioRisk
  const contributions = Object.fromEntries((risk?.details?.portfolio?.riskContribution ?? []).map((c) => [c.ticker, c]))
  const unusual = Object.fromEntries((risk?.details?.positions ?? []).map((p) => [p.ticker, p.unusualMove ?? null]))
  const rows = []
  const uncovered = []
  for (const h of my?.holdings ?? []) {
    const r = range(my.contexts?.[h.ticker])
    if (!r) { uncovered.push(h.ticker); continue }
    const stop = stopBelowRange(r)
    const c = contributions[h.ticker] ?? null
    const today = unusual[h.ticker] ?? null
    const ratio = c && c.valueShare > 0 ? c.riskShare / c.valueShare : null
    rows.push({ ticker: h.ticker, shares: h.shares, close: r.close, lower80: r.lower80, upper80: r.upper80, stop,
      lossIfStopHit: h.shares * (r.close - stop), today, wait: Boolean(today?.flag),
      valueShare: c?.valueShare ?? null, riskShare: c?.riskShare ?? null, ratio,
      ratioFlag: ratio != null && ratio > RULES.riskRatioFlag })
  }
  return { rows, uncovered }
}

/** Portfolio numbers from portfolio risk v1. Null without a portfolio range. */
export function portfolioSummary(risk) {
  const nw = risk?.page?.normalWeek
  if (typeof nw?.lowerDollars !== 'number') return null
  const top = [...(risk?.details?.portfolio?.riskContribution ?? [])].sort((a, b) => b.riskShare - a.riskShare)[0] ?? null
  const standalone = (risk?.page?.positions ?? []).reduce((s, p) => s + (p.normalWeek?.dollarMove80 ?? 0), 0)
  const rel = risk?.details?.reliability?.portfolioRanges ?? null
  return {
    badWeek: nw.lowerDollars, goodWeek: nw.upperDollars, halfWidthPct: nw.halfWidthPct, top,
    beta: risk?.details?.portfolio?.betaToSpy ?? null,
    diversification: standalone > 0 ? { standalone, combined: nw.halfWidthDollars, saved: standalone - nw.halfWidthDollars } : null,
    held: rel?.coverage80 ?? null, testDates: rel?.testDates ?? null, byMarket: rel?.byMarketState ?? null,
  }
}
