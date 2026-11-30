import { DASH } from '../../ui/format'
import { horizonLabel } from './display'
import { methodName } from './names'

export function evidenceLabel(value) {
  const labels = {
    forward: 'Forward',
    historical_simulation: 'Historical simulation',
    unclassified: 'Unclassified',
  }
  return labels[value] || (value ? String(value) : DASH)
}

export function validationLabel(value) {
  if (!value) return DASH
  const text = String(value)
  if (text.startsWith('insufficient_sample')) return text.replace('insufficient_sample', 'Too few outcomes')
  if (text.startsWith('insufficient_forward_history')) return 'Too few forecast dates'
  if (text.startsWith('not supported')) return 'Not supported'
  if (text === 'supported') return 'Supported'
  const labels = {
    passes: 'Validated',
    beat_baseline: 'Validated',
    calibrated: 'Calibrated',
    too_narrow: 'Range is too narrow',
    too_wide: 'Range is too wide',
    hit_rate_not_above_baseline: 'Not established above always buying',
    no_proven_edge: 'Not established above always buying',
    edge_not_out_of_sample: 'Edge was not out of sample',
    excess_return_unavailable: 'Excess return was not stored',
    no_excess_return: 'No excess over the market',
  }
  return labels[text] || text
}

export function horizonText(value) {
  if (typeof value === 'number') return horizonLabel(`${value}d`)
  return horizonLabel(value)
}

export function edgeText(value) {
  const points = Number(value) * 100
  if (!Number.isFinite(points)) return DASH
  const body = Math.abs(points).toFixed(1)
  if (Math.abs(points) < 0.05) return '0.0 points'
  return `${points > 0 ? '+' : '−'}${body} points`
}

export function rowsWhere(rows, evidence) {
  return (rows ?? []).filter((row) => row.evidence === evidence)
}

export function experimentalResults(summary) {
  return summary?.strongest_experimental ?? []
}

export function resultName(row) {
  const raw = row?.label || row?.strategy || row?.strategy_id
  if (!raw) return `All methods, ${horizonText(row?.horizon || row?.horizon_sessions)}`
  return methodName(raw)
}

export function verifiedFigures(summary) {
  return summary?.headline?.status === 'verified' ? summary.headline.items ?? [] : []
}

export function figureRate(item) {
  return item?.hit_rate ?? item?.holdout_hit_rate
}

export function figureBaseline(item) {
  return item?.baseline_always_up
}

export function figureCount(item) {
  return item?.n ?? item?.holdout_signals
}

export function headlineFigures(summary, stockCount) {
  const ranges = (summary?.price_range_forecasts?.historical_simulation ?? []).slice(0, 2)
  const periods = ranges.map((row) => horizonText(row.horizon_sessions))
  const coverage = ranges.map((row) => ({
    key: `range-${row.horizon_sessions}`,
    value: row.coverage80,
    kind: 'rate',
    label: `Later prices inside the ${horizonText(row.horizon_sessions)} range`,
    detail: `Built to cover 80% of outcomes. ${validationLabel(row.status)}.`,
  }))
  const stocks = Number.isFinite(stockCount) && stockCount > 0 ? [{
    key: 'stocks',
    value: stockCount,
    kind: 'count',
    label: 'Stocks with a price range',
    detail: periods.length > 1 ? `${periods.join(' and ')} from the latest close.` : 'From the latest close.',
  }] : []
  return [...coverage, ...stocks]
}
