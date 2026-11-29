import { get } from '../../api/client'
import { sessionDate, plural } from '../../ui/format'

/** Recorded paper trading of TradeLoom's own bots (public; no login). Not backtests. */
export const loadPlatformBots = () => get('/public/platform-bots')
export const loadPlatformBot = (templateId) => get(`/public/platform-bots/${encodeURIComponent(templateId)}`)

export const STATUS_LABEL = { running: 'Running', paused: 'Paused', stopped: 'Stopped' }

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
