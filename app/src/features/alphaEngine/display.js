import { DASH, dateTime, money, ratioPct, sessionDate } from '../../ui/format'

const PRICE = new Set(['open', 'high', 'low', 'close', 'entry_price', 'entry_close', 'exit_close', 'range_low', 'range_median', 'range_high', 'reference_price', 'lower80', 'lower50', 'median', 'upper50', 'upper80'])
const RATE = new Set([
  'confidence', 'accuracy', 'win_rate', 'direction_hit_rate', 'model_accuracy', 'baseline_accuracy',
  'p_final', 'stability_score', 'efficiency_rating', 'score', 'conviction', 'backtest_accuracy',
  'live_accuracy', 'threshold', 'max_score', 'ws', 'wq', 'agreement_bonus', 'ic_score', 'lift',
  'feature_importance', 'weight', 'hit_rate', 'baseline_always_up', 'coverage80', 'coverage50',
  'mean_width80_pct', 'mean_width50_pct', 'realized_accuracy', 'brier', 'calibration_score', 'mean_confidence',
])
const RETURN = new Set([
  'return_pct', 'avg_return', 'avg_residual_alpha', 'total_return_pred', 'total_return_actual',
  'total_return_error', 'mean_signed_return', 'mean_excess_vs_spy', 'mean_abs_total_return_error',
  'return_1h', 'momentum', 'predicted_return', 'edge_vs_baseline', 'median_move_pct',
])
const COUNT = new Set(['volume', 'row_count', 'n', 'prediction_count', 'candidate_count', 'signals', 'samples'])
const WHEN = new Set([
  'timestamp', 'as_of', 'as_of_date', 'created_at', 'updated_at', 'train_start', 'train_end',
  'coverage_start', 'coverage_end', 'received_at', 'month', 'prediction_start', 'prediction_end',
  'entry_date', 'exit_date', 'computed_at', 'feature_session', 'session',
])
const NAMED = new Set(['strategy_type', 'strategy_id', 'strategy', 'group_value'])

const LABELS = {
  ticker: 'Symbol',
  symbol: 'Symbol',
  strategy_type: 'Strategy',
  strategy_id: 'Strategy',
  strategy: 'Strategy',
  group_value: 'Strategy',
  as_of_date: 'As of',
  as_of: 'As of',
  entry_price: 'Reference price',
  entry_close: 'Reference price',
  exit_close: 'Exit',
  confidence: 'Confidence',
  horizon: 'Forecast period',
  horizon_days: 'Forecast period',
  horizon_sessions: 'Forecast period',
  prediction: 'Direction',
  direction: 'Direction',
  direction_hit_rate: 'Hit rate',
  total_return_pred: 'Predicted return',
  total_return_actual: 'Actual return',
  total_return_error: 'Error',
  avg_return: 'Average return',
  return_pct: 'Return',
  win_rate: 'Win rate',
  momentum: '20-session momentum',
  predicted_return: 'Predicted change',
  dataset_status: 'Status',
  row_count: 'Rows',
  candidate_count: 'Candidates',
  prediction_count: 'Predictions',
  model_accuracy: 'Accuracy',
  baseline_accuracy: 'Baseline',
  operational_status: 'Status',
  feature_importance: 'Importance',
  p_final: 'Consensus',
  n: 'Evaluated predictions',
  open: 'Open',
  high: 'High',
  low: 'Low',
  close: 'Close',
  volume: 'Volume',
  timeframe: 'Timeframe',
  timestamp: 'When',
  name: 'Name',
  score: 'Score',
  action: 'Action',
  risk: 'Risk',
  regime: 'Regime',
  accuracy: 'Accuracy',
  loop_type: 'Loop',
  status: 'Status',
  created_at: 'When',
  updated_at: 'Updated',
  hit_rate: 'Accuracy',
  baseline_always_up: 'Baseline',
  edge_vs_baseline: 'Above baseline',
  range_low: 'Lower price',
  range_median: 'Median price',
  range_high: 'Upper price',
  reference_price: 'Reference price',
  lower80: '80% lower',
  lower50: '50% lower',
  median: 'Median price',
  upper50: '50% upper',
  upper80: '80% upper',
  median_move_pct: 'Expected move',
  experimental_tilt: 'Experimental tilt',
  feature_session: 'Forecast date',
  session: 'Session',
  coverage80: '80% coverage',
  coverage50: '50% coverage',
  mean_width80_pct: '80% width',
  validation: 'Validation',
  quality: 'Quality',
  label: 'Method',
  evidence: 'Evidence',
  reason: 'Research finding',
}

const finite = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))

export function columnLabel(column) {
  return LABELS[column] || String(column).replaceAll('_', ' ')
}

export function plainName(value) {
  const text = String(value ?? '').replaceAll('_', ' ').replaceAll('-', ' ')
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : DASH
}

export function signedRatio(value, digits = 1) {
  if (!finite(value)) return DASH
  const pct = Number(value) * 100
  const body = `${Math.abs(pct).toFixed(digits)}%`
  if (Math.abs(pct) < 0.05) return body
  return `${pct > 0 ? '+' : '−'}${body}`
}

export function horizonLabel(value) {
  const match = String(value ?? '').match(/^(\d+)d$/)
  if (!match) return value ? String(value) : DASH
  const count = Number(match[1])
  return `${count} ${count === 1 ? 'session' : 'sessions'}`
}

export function directionLabel(value) {
  const labels = { buy: 'Buy', sell: 'Sell', up: 'Up', down: 'Down', hold: 'Hold', watch: 'Watch' }
  return labels[String(value ?? '').toLowerCase()] || (value ? String(value) : DASH)
}

export function verdictLabel(verdict) {
  const labels = {
    no_proven_edge: 'No proven edge',
    edge_not_out_of_sample: 'Edge not out of sample',
    beat_baseline: 'Beat its baseline',
    not_evaluated: 'Edge not evaluated',
  }
  return labels[verdict] || labels.not_evaluated
}

export function displayValue(column, value) {
  if (value == null || value === '') return DASH
  if (typeof value === 'object') return JSON.stringify(value)
  if (column === 'horizon' || column === 'horizon_days' || column === 'horizon_sessions') {
    return column === 'horizon' ? horizonLabel(value) : horizonLabel(`${value}d`)
  }
  if (column === 'prediction' || column === 'direction' || column === 'action') return directionLabel(value)
  if (NAMED.has(column)) return plainName(value)
  if (WHEN.has(column)) {
    const text = String(value)
    if (text.length <= 10) return sessionDate(text, { year: true })
    return dateTime(text) || text
  }
  if (!finite(value)) return String(value)
  if (PRICE.has(column)) return money(value)
  if (RATE.has(column)) return ratioPct(value)
  if (RETURN.has(column)) return signedRatio(value)
  if (COUNT.has(column)) return Number(value).toLocaleString('en-US', { maximumFractionDigits: 0 })
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 })
}

function csvCell(value) {
  const text = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function downloadCsv(filename, columns, rows) {
  const lines = [
    columns.map(columnLabel).join(','),
    ...(rows ?? []).map((row) => columns.map((column) => csvCell(row[column])).join(',')),
  ]
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
