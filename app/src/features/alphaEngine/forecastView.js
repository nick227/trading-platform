import { researchFinding } from './findings'

export function rangeRows(rows) {
  return (rows ?? []).map((row) => ({
    ticker: row.ticker,
    horizon_sessions: row.horizon_sessions,
    reference_price: row.close,
    lower80: row.lower80,
    median: row.median,
    upper80: row.upper80,
    median_move_pct: row.median_move_pct,
    feature_session: row.feature_session,
  }))
}

export function forecastStockCount(summary, latest) {
  const total = Number(latest?.total)
  if (!Number.isFinite(total) || total <= 0) return null
  const horizons = new Set((summary?.price_range_forecasts?.historical_simulation ?? []).map((row) => row.horizon_sessions).filter((value) => value != null))
  if (horizons.size > 1 && total % horizons.size === 0) return total / horizons.size
  if (horizons.size <= 1) return total
  return null
}

export function discoveryRows(rows) {
  return (rows ?? []).map((row) => ({
    symbol: row.symbol,
    strategy_type: row.strategy_type,
    reason: researchFinding(row.reason),
    session: row.as_of_date,
  }))
}
