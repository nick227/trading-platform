import { get } from '../../api/client'
import { sessionDate, plural } from '../../ui/format'
import { BOT_STATUS_LABEL } from '../../ui/status'

/** Recorded paper trading of TradeLoom's own bots (public; no login). Not backtests. */
export const loadPlatformBots = () => get('/public/platform-bots')
export const loadPlatformBot = (templateId) => get(`/public/platform-bots/${encodeURIComponent(templateId)}`)

export const STATUS_LABEL = BOT_STATUS_LABEL

/** Actual evaluation-derived status for a bot card, avoiding blanket "Running" claims. */
export function programStatusLabel(program) {
  if (!program) return 'Unavailable'
  if (program.status === 'stopped') return STATUS_LABEL.stopped || 'Stopped'
  if (program.status === 'paused') return STATUS_LABEL.paused || 'Paused'
  const ev = program.latestEvaluation
  if (!ev) return program.status === 'running' ? 'Enabled · Not evaluated yet' : (STATUS_LABEL[program.status] ?? program.status ?? 'Unknown')
  const when = ev.session ? ` (${sessionDate(ev.session)})` : ''
  switch (ev.outcome) {
    case 'error':
      return `Error${when}`
    case 'skipped_stale_data':
      return `Waiting · Stale data${when}`
    case 'provider_disabled':
      return `AI disabled${when}`
    case 'budget_capped':
      return `Budget capped${when}`
    case 'blocked_by_risk':
      return `Held by safety${when}`
    case 'order_admitted':
      return `Active · Order admitted${when}`
    case 'hold':
    case 'rule_not_met':
    case 'no_signal':
    case 'no_qualified_signal':
      return `Active · Held${when}`
    case 'paused':
      return `Paused${when}`
    default:
      return `Evaluated${when}`
  }
}

export const RECORDED_LABEL = 'Recorded paper trading'
export const RECORDED_DISCLOSURE = 'Simulated paper trades recorded by TradeLoom’s own bots, including losses. Not investor accounts; past results don’t predict future results.'

/** One honest sentence about how much history exists. */
export function historyNote(bot) {
  if (!bot) return 'Not running yet'
  const since = bot.startSession ? sessionDate(bot.startSession, { year: true }) : null
  if (bot.historyState === 'no_trades') {
    return since
      ? `No trades yet · watching since ${since}${bot.sessionsTracked ? ` (${plural(bot.sessionsTracked, 'session')})` : ''}`
      : 'No trades yet'
  }
  if (bot.historyState === 'limited') return `Early record · ${plural(bot.sessionsTracked, 'session')} since ${since} — too short to judge`
  return `Recorded since ${since} · ${plural(bot.sessionsTracked, 'session')}`
}

/** What a side/reason means in plain words for transaction and activity lists. */
export const ACTIVITY_LABEL = {
  order: 'Order placed',
  held_by_risk: 'Held by risk check',
  waiting: 'No trade',
  decision: 'Decision',
  rule: 'Rule',
  paused: 'Paused',
  started: 'Started',
  error: 'Check failed',
}

// Plain reasons a check didn't trade. Matched by prefix: reason codes carry rule-specific suffixes.
const WHY_NOT = [
  ['acted_this_session', 'it already traded today', 'Already traded today'],
  ['cadence_not_due', 'it runs on its weekly schedule', 'Runs on its weekly schedule'],
  ['research_unavailable', 'external research data isn’t enabled right now', 'External research data isn’t enabled right now'],
  ['no_qualified_signal', 'no stock met its qualification criteria', 'No stock met its qualification criteria'],
  ['skipped_stale_data', 'market data wasn’t fresh enough for this session', 'Market data wasn’t fresh enough for this session'],
  ['provider_disabled', 'its AI research provider isn’t enabled right now', 'AI research provider isn’t enabled right now'],
  ['budget_capped', 'it reached its AI research budget cap', 'Reached its AI research budget cap'],
  ['risk_per_trade', 'the order exceeded the 2% per-trade safety limit', 'Order exceeded the 2% per-trade safety limit'],
  ['position_size', 'the order exceeded the single-position cap', 'Order exceeded the single-position cap'],
  ['rebuy_still_holding', 'it is still holding its current position', 'Still holding its current position'],
  ['rebuy_drop_not_met', 'the price hasn’t dropped enough below its last sale to rebuy', 'Price hasn’t dropped enough to rebuy'],
  ['take_profit_not_hit', 'the price hasn’t reached its profit target yet', 'Price hasn’t reached its profit target yet'],
  ['open_check_complete', 'it checked at market open with no pending orders', 'Checked at market open with no pending orders'],
  ['open_orders_settled', 'it settled accepted orders at market open', 'Settled accepted orders at market open'],
  ['cooldown', 'it’s waiting the set time between trades', 'Waiting the set time between trades'],
  ['price_change', 'the price hasn’t moved enough yet', 'Price hasn’t moved enough yet'],
  ['price_above', 'the price hasn’t reached its buy level', 'Price hasn’t reached its buy level'],
  ['price_below', 'the price hasn’t reached its sell level', 'Price hasn’t reached its sell level'],
  ['trend_filter', 'the market isn’t in an uptrend', 'Market isn’t in an uptrend'],
  ['position_limit', 'it already holds as many shares as allowed', 'Already holds the maximum shares allowed'],
  ['daily_loss', 'it hit its daily loss limit', 'Reached its daily loss limit'],
  ['relative_volume', 'trading volume is too low', 'Trading volume is too low'],
  ['no_research_prediction', 'there’s no research signal for this stock', 'No Alpha Engine research for this stock yet'],
  ['research', 'there’s no usable research signal', 'No usable research signal'],
  ['no_position', 'it has no shares to sell', 'No shares to sell'],
  ['stop_loss_not_hit', 'the price hasn’t fallen to its stop level', 'Price hasn’t fallen to its stop level'],
  ['market_closed', 'the market was closed', 'Market was closed'],
  ['time_window', 'it’s outside its trading hours', 'Outside configured trading hours'],
  ['inflight', 'an earlier order is still being filled', 'Earlier order is still being filled'],
  ['refused_recently', 'its last order was turned down, so it’s waiting before trying again', 'Waiting before retrying after a turned-down order'],
]

function whyNot(a) {
  const code = String(a.reason ?? '')
  const hit = WHY_NOT.find(([prefix]) => code.startsWith(prefix))
  if (hit) return hit[1]
  if (/no ranked alpha prediction/i.test(a.summary ?? '')) return 'there’s no research signal for this stock'
  return 'its conditions weren’t met'
}

export function explainActivity(a) {
  if (!a) return ''
  const code = String(a.reason ?? '')
  const summary = String(a.summary ?? '')
  if (a.kind === 'waiting' || a.kind === 'rule') {
    const symMatch = summary.match(/\bfor\s+([A-Z]{1,5})\b/)
    if (code.startsWith('no_research_prediction') || /no ranked alpha prediction/i.test(summary)) {
      return symMatch ? `No Alpha Engine research for ${symMatch[1]} yet, so no trade.` : 'No Alpha Engine research for this stock yet'
    }
    const hit = WHY_NOT.find(([prefix]) => code.startsWith(prefix))
    if (hit) return hit[2]
    if (summary && !/_|blocked:/i.test(summary)) return summary
    return 'Entry or exit conditions weren’t met'
  }
  if (a.kind === 'held_by_risk') {
    return code === 'execution_moderate' || /liquid|volume/i.test(code)
      ? 'Trading volume too low'
      : 'Safety check held the order'
  }
  if (a.kind === 'error') return 'Could not complete this check'
  return summary || ACTIVITY_LABEL[a.kind] || ''
}

export function cleanActivityRows(activity = []) {
  const seen = new Set()
  const rows = []
  for (const item of activity ?? []) {
    const text = explainActivity(item)
    if (!text) continue
    const dateLabel = item.at
      ? new Date(item.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      : ''
    const key = `${dateLabel}|${item.kind}|${text}`
    if (seen.has(key)) continue
    seen.add(key)
    rows.push({ ...item, text })
  }
  return rows
}

const SIDE_WORD = { buy: 'Bought', sell: 'Sold' }

/** One plain sentence: did the latest check trade, and why or why not. */
export function explainLatest(a) {
  if (!a) return null
  const text = String(a.summary ?? '')
  switch (a.kind) {
    case 'order': {
      const side = text.match(/\b(buy|sell)\b/i)?.[1]?.toLowerCase()
      const symbol = text.match(/\b[A-Z]{1,5}\b/)?.[0]
      return side && symbol ? `${SIDE_WORD[side]} ${symbol} — its conditions were met.` : 'Placed a trade — its conditions were met.'
    }
    case 'decision': {
      const m = text.match(/\b(BUY|SELL|buy|sell)\b[^A-Z]*\b([A-Z]{1,5})\b/)
      return m ? `Decided to ${m[1].toLowerCase()} ${m[2]}.` : 'Made a trading decision.'
    }
    case 'held_by_risk': {
      const code = String(a.reason ?? '')
      if (/volume|liquid/i.test(code)) return 'No trade — trading volume was too low to trade safely.'
      if (code === 'execution_moderate' || code === 'execution_weak') return 'No trade — order confidence did not meet the safety threshold.'
      if (code === 'risk_per_trade') return 'No trade — the order exceeded the 2% per-trade safety limit.'
      if (code === 'position_size') return 'No trade — the order exceeded the single-position cap.'
      return 'No trade — the safety check didn’t allow it.'
    }
    case 'waiting':
    case 'rule':
      return `No trade — ${whyNot(a)}.`
    case 'error': return 'The check couldn’t be completed.'
    case 'paused': return 'Paused.'
    case 'started': return 'Started; no checks yet.'
    default: return null
  }
}
