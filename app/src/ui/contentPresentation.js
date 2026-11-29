/** Human-facing presentation only. Never used for order or risk evaluation. */
export const EVIDENCE_LABELS = Object.freeze({
  forward: 'Simulated results since publication',
  '5Y': 'Historical test · five years',
  '1Y': 'Historical test · last year',
  holdout: 'Historical test on later data',
})

export function evidenceLabel(window) {
  return EVIDENCE_LABELS[window] ?? 'Trading results'
}

/** Distinguishes missing evidence from zero performance. */
export function evidenceState(summary, window = 'forward') {
  if (summary?.status === 'ok') return null
  if (summary?.status === 'awaiting_sessions' || summary?.status === 'pending' || (!summary && window === 'forward')) {
    return {
      title: 'Results pending',
      description: summary?.reason || 'This strategy has not recorded any qualifying forward paper trades. Performance results will become available when sufficient verified trading activity exists.',
    }
  }
  if (summary?.status === 'not_backtestable') {
    if (summary?.reason?.includes('not configured')) {
      return {
        title: 'Evaluation not configured',
        description: summary.reason,
      }
    }
    return {
      title: 'Historical results are not available',
      description: summary?.reason || 'This strategy cannot be evaluated using the standard historical test.',
    }
  }
  if (summary?.status === 'insufficient_data') return {
    title: 'Not enough market data',
    description: 'There is not enough evidence to show a reliable result for this period.',
  }
  return { title: 'Results unavailable', description: 'The requested performance information could not be shown.' }
}

export function decisionState(status, count) {
  if (status === 'loading') return { title: 'Loading decisions', description: 'Retrieving the strategy’s recorded evaluations.' }
  if (status === 'error') return { title: 'Decisions unavailable', description: 'Recorded decisions could not be loaded. This does not mean the strategy made no decisions.' }
  if (!count) return { title: 'No recorded decisions yet', description: 'When the strategy records evaluations, the decisions and supporting evidence will appear here.' }
  return null
}

/** Explain real structured facts; never infer a strategy's trading conditions. */
export function strategyOverview(strategy) {
  const published = String(strategy?.description ?? strategy?.design?.objective ?? '').trim()
  if (published) return published
  return 'A complete explanation of this strategy’s trading approach has not yet been published. Its available settings and recorded results appear below.'
}

export function uniqueStatements(items) {
  const seen = new Set()
  return (items ?? []).filter(item => {
    const value = String(item ?? '').trim()
    const normalized = value.toLocaleLowerCase().replace(/[.\s]+$/g, '')
    if (!normalized || seen.has(normalized)) return false
    seen.add(normalized)
    return true
  })
}

export function describeEvaluationTiming(config = {}, { isAi = false } = {}) {
  if (isAi) return 'After each trading-day close'
  if (config.schedule?.frequency === 'daily') return 'Every trading day'
  return null
}
