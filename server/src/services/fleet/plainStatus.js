/**
 * Public wording for bot checks and events. Evaluations and bot events keep their technical
 * summaries (reason codes, flag names, sizing arithmetic) for Admin; anything served to the
 * public goes through here first and becomes one short, plain sentence, or is left out when it
 * describes internal plumbing rather than the bot's trading.
 */

const subject = symbols => {
  const list = (Array.isArray(symbols) ? symbols : []).filter(Boolean)
  if (list.length === 1) return list[0]
  return list.length ? 'its stocks' : 'the market'
}

// Reason codes by prefix (codes can carry suffixes). Each returns the sentence for the symbols checked.
const BY_REASON = [
  [['stale_market_data', 'market_data_not_fresh', 'fresh_market_data_unavailable', 'skipped_stale_data', 'no_current_session', 'not_current_completed_exchange_session', 'stale_price_data', 'no_price_available'],
    () => 'Waited for the latest closing prices.'],
  [['cadence_not_due', 'not_exchange_trading_day', 'market_closed', 'time_window'], () => 'Not a scheduled trading day for this bot.'],
  [['bot_paused', 'paper_bot_disabled', 'personal_paper_bot_disabled', 'personal_paper_bot_not_active'], () => 'Paused.'],
  [['flagship_not_enabled', 'provider_disabled', 'paid_calls_disabled', 'personal_ai_spending_not_enabled'],
    () => 'AI research is switched off, so it did not trade.'],
  [['alpha_pipeline', 'research_unavailable'], () => 'Alpha Engine research was unavailable, so it did not trade.'],
  [['budget_capped', 'budget_exceeded'], () => 'Reached its research budget for now.'],
  [['no_research_prediction', 'no_alpha', 'no_ranked'], s => `No Alpha Engine research for ${s} yet, so no trade.`],
  [['no_qualified_signal', 'no_eligible_research_candidates', 'no_eligible_candidates', 'no_actionable_signal', 'hold'], s => `Reviewed ${s}; nothing met its rules.`],
  [['orders_queued', 'order_admitted'], s => `Placed paper orders for ${s} at the next open.`],
  [['open_orders_settled'], () => 'Filled its orders at the open.'],
  [['open_check_complete'], () => 'Checked the open; nothing to fill.'],
  [['acted_this_session', 'prediction_already_acted'], () => 'Already traded today.'],
  [['cooldown', 'refused_recently', 'inflight'], () => 'Waiting before trading again.'],
  [['research_claim_exists'], () => 'Research was already running; it will check again next session.'],
  [['risk_inputs_unavailable', 'risk_evaluation_failed'], () => 'Its safety check could not run, so it did not trade; it checks again next session.'],
  [['cycle_error', 'research_failed', 'collection_failed'], () => 'The check did not finish; it runs again next session.']
]

/** Risk-related inactivity says which limit held the order, in words. */
function riskSentence(text, reason = null) {
  const t = String(text ?? '')
  const r = String(reason ?? '')
  if (r === 'below_one_share_within_limits') {
    const sym = t.match(/One share of ([A-Z.]{1,6})/)?.[1]
    return `Held: one share${sym ? ` of ${sym}` : ''} costs more than its limits allow.`
  }
  if (r === 'execution_moderate' || r === 'execution_weak' || /liquid|volume/i.test(r)) return 'Held: trading volume was too low.'
  if (r.startsWith('stress_')) return 'Held while it recovers from recent losses.'
  if (r.startsWith('exposure_')) return 'Held: its holdings are already concentrated.'
  const cap = t.match(/exceeds (\d+(?:\.\d+)?)% cap/)
  if (cap) return `Held: the order was larger than its ${Number(cap[1])}% position limit.`
  const risk = t.match(/exceeds (\d+(?:\.\d+)?)% limit/)
  if (risk) return `Held: the order risked more than its ${Number(risk[1])}% per-trade limit.`
  if (/volume|liquid/i.test(t)) return 'Held: trading volume was too low.'
  return 'Held by a safety limit.'
}

const INTERNAL = /smoke|connectivity|ENABLE_|_ENABLED|provider\b.*\bpassed|\bdry[- ]run\b|\bmigrat/i
const TECHNICAL = /[a-z]+_[a-z_]+|ENABLE_|\b\d{4}-\d{2}-\d{2}\b.*\b(expected|latest completed)\b|\$\d+\.\d{2}.*exceeds/i

function byReason(code, symbols) {
  const c = String(code ?? '')
  if (!c) return null
  const hit = BY_REASON.find(([prefixes]) => prefixes.some(p => c.startsWith(p)))
  return hit ? hit[1](subject(symbols)) : null
}

/** One plain sentence for a bot evaluation, from its outcome and reason code (never its raw summary unless it is already plain). */
export function plainEvaluation({ outcome, reasonCode, humanSummary, symbolsEvaluated } = {}) {
  if (outcome === 'blocked_by_risk') return riskSentence(humanSummary, reasonCode)
  const s = subject(symbolsEvaluated)
  const fromReason = byReason(reasonCode, symbolsEvaluated) ?? byReason(outcome, symbolsEvaluated)
  if (fromReason) return fromReason
  if (outcome === 'error') return 'The check did not finish; it runs again next session.'
  const text = String(humanSummary ?? '').trim()
  if (text && !TECHNICAL.test(text) && !INTERNAL.test(text) && text.length <= 140) return text
  return outcome === 'paused' ? 'Paused.' : `Reviewed ${s}; no trade.`
}

/**
 * A bot event for public display: { summary } in plain words, or null when the event is internal
 * plumbing (connectivity checks, provider smoke tests) that says nothing about trading.
 */
export function plainActivity({ kind, reason, summary } = {}) {
  const text = String(summary ?? '').trim()
  if (INTERNAL.test(text)) return null
  if (kind === 'held_by_risk') return riskSentence(text, reason)
  if (kind === 'error') return 'The check did not finish; it runs again next session.'
  if (['waiting', 'rule'].includes(kind)) {
    const sym = text.match(/\bfor\s+([A-Z]{1,5})\b/)?.[1]
    if (/no ranked alpha prediction/i.test(text)) return byReason('no_research_prediction', sym ? [sym] : [])
    const fromReason = byReason(reason, sym ? [sym] : [])
    if (fromReason) return fromReason
    if (!TECHNICAL.test(text)) return text
    return sym ? `Waiting; ${sym} did not meet its conditions.` : 'Waiting; its conditions were not met.'
  }
  if (kind === 'decision') {
    const m = text.match(/Signal generated: (buy|sell) for ([A-Z]{1,5})/i)
    if (m) return `Signal to ${m[1].toLowerCase()} ${m[2]}.`
  }
  return TECHNICAL.test(text) ? null : text
}
