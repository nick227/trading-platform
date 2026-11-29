import { DASH } from '../../ui/format'
import { horizonLabel } from './display'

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
  if (String(value).startsWith('insufficient_sample')) return String(value).replace('insufficient_sample', 'Too few outcomes')
  const labels = {
    passes: 'Validated',
    hit_rate_not_above_baseline: 'Not established above always buying',
    excess_return_unavailable: 'Excess return was not stored',
    no_excess_return: 'No excess over the market',
  }
  return labels[value] || String(value)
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

function publicationValidation(verdict) {
  if (verdict === 'beat_baseline') return 'passes'
  if (verdict === 'no_proven_edge' || verdict === 'edge_not_out_of_sample') return 'hit_rate_not_above_baseline'
  return verdict
}

export function measuredResults(summary) {
  const results = []
  for (const row of summary?.prediction_accuracy?.by_evidence_and_horizon ?? []) {
    if (row.hit_rate == null) continue
    results.push({
      key: `${row.evidence}-${row.horizon}`,
      name: 'All methods',
      horizon: row.horizon,
      evidence: row.evidence,
      accuracy: row.hit_rate,
      baseline: row.baseline_always_up,
      edge: row.edge_vs_baseline,
      n: row.n,
      validation: row.validation,
    })
  }
  const publication = summary?.research_publication
  if (publication?.holdout_hit_rate != null) {
    results.push({
      key: `publication-${publication.strategy}`,
      name: publication.strategy,
      evidence: publication.evidence || 'historical_simulation',
      accuracy: publication.holdout_hit_rate,
      baseline: publication.baseline_always_up,
      n: publication.holdout_signals,
      validation: publicationValidation(publication.verdict),
    })
  }
  for (const row of summary?.strategy_effectiveness?.forward ?? []) {
    if (row.hit_rate == null) continue
    results.push({
      key: `forward-${row.strategy}-${row.horizon}`,
      name: row.strategy,
      horizon: row.horizon,
      evidence: 'forward',
      accuracy: row.hit_rate,
      baseline: row.baseline_always_up,
      edge: row.edge_vs_baseline,
      n: row.n,
      validation: row.validation,
    })
  }
  return results.sort((a, b) => (b.n || 0) - (a.n || 0))
}

export function explainForecast(summary, strategy, horizon) {
  const predictions = summary?.strategy_effectiveness?.predictions ?? []
  const matched = predictions.find((row) => row.strategy_id === strategy && row.horizon === horizon)
  if (matched) return matched
  const forward = (summary?.strategy_effectiveness?.forward ?? []).find((row) => row.strategy === strategy && row.horizon === horizon)
  if (forward) return forward
  const publication = summary?.research_publication
  if (publication?.strategy === strategy) {
    return {
      evidence: publication.evidence || 'historical_simulation',
      hit_rate: publication.holdout_hit_rate,
      baseline_always_up: publication.baseline_always_up,
      validation: publicationValidation(publication.verdict),
      n: publication.holdout_signals,
    }
  }
  return null
}
