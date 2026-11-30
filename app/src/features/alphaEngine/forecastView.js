import { researchFinding } from './findings'

export function experimentalTilt(value) {
  const tilt = value?.tilt
  if (!tilt) return null
  const sentence = `${String(tilt).charAt(0).toUpperCase()}${String(tilt).slice(1)}`
  return `${sentence}. Experimental, not supported.`
}

export function rangeRows(rows) {
  return (rows ?? []).map((row) => ({
    ticker: row.ticker,
    horizon_sessions: row.horizon_sessions,
    reference_price: row.close,
    lower80: row.lower80,
    lower50: row.lower50,
    median: row.median,
    upper50: row.upper50,
    upper80: row.upper80,
    median_move_pct: row.median_move_pct,
    experimental_tilt: experimentalTilt(row.experimental_direction),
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
