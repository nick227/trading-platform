/** Shared, factual display helpers for strategy details. No trading logic. */
export const STRATEGY_COPY = Object.freeze({
  results: 'Published strategy performance',
  decisions: 'Recorded AI strategy evaluations',
  settings: 'Settings',
  details: 'Details',
  noDecisions: 'No decisions yet.',
  noResults: 'No results yet.',
  decisionsUnavailable: 'Recorded strategy evaluations could not be loaded. This does not mean that no evaluations occurred.',
  loadingDecisions: 'Loading decisions',
})

export function strategyWindowOptions(windows = [], design = {}, { forwardOnly = false } = {}) {
  if (forwardOnly) return ['forward']
  return windows.filter((w) => !['development', 'holdout'].includes(w) || Boolean(design?.developmentEnd))
}

export function decisionCounts(evaluations = []) {
  return evaluations.reduce((counts, item) => {
    counts.evaluated += 1
    if (item.action === 'BUY' || item.action === 'SELL') counts.actionable += 1
    return counts
  }, { evaluated: 0, actionable: 0 })
}

export function decisionLabel(action) {
  return ['BUY', 'SELL', 'HOLD'].includes(action) ? action : '—'
}

/** Stored template ids stay. These names are what the catalog and unedited bots show. */
const RULE_DISPLAY_NAMES = Object.freeze({
  tmpl_momentum_buy: { name: 'Price trigger', legacy: ['Momentum Buy'] },
  tmpl_dca_accumulator: { name: 'Scheduled buy', legacy: ['DCA Accumulator'] },
  tmpl_momentum_sell: { name: 'Rise and exit', legacy: ['Momentum Exit', 'Momentum Sell'] },
  tmpl_loss_guard: { name: 'Buy with a stop', legacy: ['Loss Guard'] },
  tmpl_spy_trend_filter: { name: 'Trend hold', legacy: ['SPY Trend Filter'] },
})

const WORKING_CAPITAL_TEMPLATES = new Set([
  'tmpl_momentum_sell',
  'tmpl_loss_guard',
  'tmpl_spy_trend_filter',
  'tmpl_alpha_research',
  'tmpl_take_profit_rebuy',
])

export const ORDER_SIZE_LABEL = 'Order size ($)'

/** Buy-only rules cap what they invest. Rules that sell reuse the cash. */
export function capitalFieldLabel(templateId, { recycles = false } = {}) {
  if (recycles || WORKING_CAPITAL_TEMPLATES.has(templateId)) return 'Working capital ($)'
  return 'Most it will invest ($)'
}

/** Legacy template ID is retained; display current verified strategy name. A name the user edited stays. */
export function strategyDisplayName(strategy) {
  const id = strategy?.templateId ?? strategy?.id
  if (id === 'tmpl_ai_catalyst_momentum') return 'AI Momentum & Technical Breakout'
  const mapped = RULE_DISPLAY_NAMES[id]
  const current = strategy?.name
  if (mapped && (!current || current === mapped.name || mapped.legacy.includes(current))) return mapped.name
  return current ?? 'Strategy'
}
