import { DASH, ratioPct } from '../../ui/format'
import { horizonLabel, plainName } from './display'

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
  if (!raw) return `All methods · ${horizonText(row?.horizon || row?.horizon_sessions)}`
  return plainName(String(raw).replaceAll('-', '_'))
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

export function headlineFigures(summary) {
  const ranges = (summary?.price_range_forecasts?.historical_simulation ?? []).slice(0, 2).map((row) => ({
    key: `range-${row.horizon_sessions}`,
    value: row.coverage80,
    kind: 'rate',
    label: `${horizonText(row.horizon_sessions)} range`,
    detail: `80% band · ${validationLabel(row.status)}`,
  }))
  const top = experimentalResults(summary)[0]
  const edge = top?.edge_vs_baseline == null ? [] : [{
    key: `edge-${top.label}`,
    value: top.edge_vs_baseline,
    kind: 'edge',
    label: resultName(top),
    detail: [evidenceLabel(top.evidence), top.hit_rate == null ? null : `${ratioPct(top.hit_rate)} vs ${ratioPct(top.baseline_always_up)}`].filter(Boolean).join(' · '),
  }]
  const publication = summary?.research_publication
  const sameAsTop = publication?.strategy && top?.label && String(top.label).includes(publication.strategy)
  const published = !publication?.holdout_hit_rate || sameAsTop ? [] : [{
    key: `pub-${publication.strategy}`,
    value: publication.holdout_hit_rate,
    kind: 'rate',
    label: resultName({ label: publication.strategy }),
    detail: `vs ${ratioPct(publication.baseline_always_up)} always buy · ${evidenceLabel(publication.evidence)}`,
  }]
  return [...ranges, ...edge, ...published].slice(0, 4)
}
