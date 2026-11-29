/**
 * One status read for the flagship and the personal bot.
 * Ownership stays with the caller. These sentences do not change with it.
 */
import { nextOpenLabel, nextResearchCycleSentence, researchClockOff } from './aiFleetClock.js'

function countSentence(count, singular, plural) {
  return `${count} ${count === 1 ? singular : plural}`
}

function queuedSentence(count, env) {
  if (count <= 0) return 'No orders are queued.'
  if (researchClockOff(env)) {
    return countSentence(count, 'order already queued is not settled while the research clock is off.',
      'orders already queued are not settled while the research clock is off.')
  }
  const verb = count === 1 ? 'order already queued still settles' : 'orders already queued still settle'
  const pronoun = count === 1 ? 'it' : 'them'
  return `${count} ${verb} at the next open, ${nextOpenLabel()}. Pause does not cancel ${pronoun}.`
}

function positionSentence(count) {
  if (count <= 0) return 'No open positions.'
  const noun = count === 1 ? 'open position will stay open' : 'open positions will stay open'
  return `${count} ${noun}. No automatic liquidation. Protective exits already armed still run.`
}

function accountSentence(accountKind) {
  if (accountKind === 'simulated' || accountKind === 'internal_sim' || accountKind === 'default_simulated_paper' || !accountKind) {
    return 'Simulated account. AI is not using a brokerage account.'
  }
  return 'Brokerage account. AI is not using this account.'
}

export function readAiBotBrief({
  bot = null,
  queuedOrdersCount = 0,
  openPositionsCount = 0,
  researchedSymbols = [],
  decision = null,
  positions = [],
  benchmark = null,
  spendingEnabled = true,
  accountKind = 'simulated',
  env = process.env
} = {}) {
  const disabled = !bot || bot.deletedAt
  const paused = !disabled && bot.enabled !== true
  const clockOff = researchClockOff(env)
  const doing = disabled
    ? 'This bot is not running.'
    : paused
      ? 'This bot is paused. Research stays off and no new orders are created.'
      : clockOff
        ? 'This bot is on, and the research clock is off.'
        : 'This bot is running and will research on the weekday clock.'
  const researched = researchedSymbols.length
    ? `Researched ${researchedSymbols.join(', ')}.`
    : 'No companies have been researched.'
  const decisionSentence = decision?.symbol && decision?.why
    ? `${decision.symbol} ${String(decision.action || 'decision').toLowerCase()}: ${decision.why}`
    : 'No decision has been recorded.'
  const held = positions.filter(position => position.symbol)
  const heldCount = Math.max(openPositionsCount, held.length)
  const positionDetail = held.length
    ? held.map(position => position.whyOpen
      ? `${position.symbol}. Why this position is open: ${position.whyOpen}`
      : position.symbol).join(' ')
    : positionSentence(heldCount)
  const benchmarkSentence = benchmark
    ? `Simulated validation. Bot return ${benchmark.botReturnPct}%, versus the market ${benchmark.marketReturnPct}%, versus the technical baseline ${benchmark.technicalReturnPct}%.`
    : 'No simulated validation has been recorded for this window.'
  const blocker = disabled
    ? 'Nothing is waiting on you while this bot is not running.'
    : paused
      ? 'Resume the bot when you want research to run again.'
      : spendingEnabled
        ? 'Nothing is blocking this bot.'
        : 'Research stays off until AI spending is turned on.'
  return {
    liveTradingControl: false,
    sentences: {
      doing,
      researched,
      decision: decisionSentence,
      positions: positionDetail,
      benchmark: benchmarkSentence,
      nextCycle: paused
        ? 'Research stays off while this bot is paused.'
        : nextResearchCycleSentence(env),
      blocker,
      ifPaused: `Research stays off and no new orders are created. ${queuedSentence(queuedOrdersCount, env)} ${positionSentence(heldCount)}`,
      account: accountSentence(accountKind)
    }
  }
}
