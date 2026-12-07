import { BLOCK_COPY, PLAYBOOK_LABEL, STAND_DOWN_LABEL, price } from './copy.js'
import { instrumentLabel } from './instruments.js'

const MEANING = {
  failed_auction_reversal: 'a reversal back inside the range after a stalled breakout',
  value_reclaim_mean_reversion: 'a failed push that comes back through value',
  range_breakout_squeeze: 'acceptance outside balance that holds',
  liquidity_sweep_fade: "a mean-reversion pullback inside yesterday's range"
}

const WAIT = {
  failed_auction_reversal: (zone, vol) => `Wait for a five-minute bar to test ${zone} with at least ${vol} contracts before acting.`,
  value_reclaim_mean_reversion: (zone, vol) => `Wait for a five-minute bar to reclaim ${zone} with at least ${vol} contracts before acting.`,
  range_breakout_squeeze: (zone, vol) => `Wait for a five-minute bar to hold through ${zone} with at least ${vol} contracts before acting.`,
  liquidity_sweep_fade: (zone, vol) => `Wait for a five-minute bar to dip into ${zone} with at least ${vol} contracts and reject higher before acting.`
}

function zoneOf(chart) {
  return `${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}`
}

function rangeOf(chart) {
  return `${price(chart.valueArea.val)}–${price(chart.valueArea.vah)}`
}

export function strategyTitle(playbookId) {
  return PLAYBOOK_LABEL[playbookId] ?? 'Session Plan'
}

export function formatSessionDay(sessionDate) {
  if (!sessionDate) return 'Session date pending'
  return new Date(`${sessionDate}T12:00:00.000Z`).toLocaleDateString('en-US', {
    weekday: 'long', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
  })
}

export function formatCardWhen(isoStamp, sessionDate) {
  const stamp = isoStamp || (sessionDate ? `${sessionDate}T14:30:00.000Z` : null)
  if (!stamp) return 'Time pending'
  const at = new Date(stamp)
  const day = at.toLocaleDateString('en-US', {
    weekday: 'long', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York'
  })
  const time = at.toLocaleTimeString('en-US', {
    hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/New_York'
  })
  return `${day} · ${time}`
}

function planRules(snapshot) {
  const { chart, guardrails } = snapshot
  return [
    { label: 'Target Zone', value: zoneOf(chart) },
    { label: 'Stop', value: price(chart.hardInvalidation) },
    { label: 'Min Volume', value: price(guardrails.minFiveMinVolume) },
    { label: 'Window', value: `${guardrails.sessionWindowMinutes}m` },
    { label: 'Max Losses', value: String(guardrails.maxConsecutiveLosses) }
  ]
}

function morningBody(snapshot) {
  const { chart, context, guardrails } = snapshot
  const symbol = snapshot.symbol ?? 'This market'
  const zone = zoneOf(chart)
  const stop = price(chart.hardInvalidation)
  const meaning = MEANING[context.activePlaybookId] ?? 'the active session plan'
  const wait = (WAIT[context.activePlaybookId] ?? WAIT.liquidity_sweep_fade)(zone, price(guardrails.minFiveMinVolume))
  const habit = guardrails.isMicroHabitMode
    ? ' Position size is cut so this session practices the rules.'
    : ''
  return [
    `This morning on ${symbol}, price is working inside the ${rangeOf(chart)} value area, with the midpoint near ${price(chart.valueArea.poc)}. The plan is ${meaning}. Look for price to work the ${zone} band, and treat anything below ${stop} as the end of the idea.`,
    `${wait}${habit}`
  ]
}

function statusBody(snapshot) {
  const { chart, context, fourGates, lifecycleState, standDownReason, guardrails } = snapshot
  const zone = zoneOf(chart)
  const vol = price(guardrails.minFiveMinVolume)
  if (lifecycleState === 'AUDITED') return 'The session is reviewed. The stored record below is complete.'
  if (lifecycleState === 'STAND_DOWN') return STAND_DOWN_LABEL[standDownReason]
  if (lifecycleState === 'ACTIVE_TRADE') return 'A trade is open. Close it in R when the move stalls or the target is hit.'
  if (fourGates.qualified) return 'This five-minute bar qualifies. You may log the trade in R.'
  if (fourGates.blockedByGate) return BLOCK_COPY[fourGates.blockedByGate]
  return (WAIT[context.activePlaybookId] ?? WAIT.liquidity_sweep_fade)(zone, vol)
}

/** Identity lines for the page header. No strategy prescription here. */
export function pageIdentity(snapshot) {
  const day = formatSessionDay(snapshot.sessionDate)
  const chart = snapshot.timeframe === '1h' ? 'Hourly Chart' : '5-Minute Chart'
  return {
    instrument: instrumentLabel(snapshot.symbol),
    sessionLine: `${day} · ${chart}`
  }
}

/** Frozen morning plan fields used by the message log. */
export function morningNote(snapshot) {
  const frozen = {
    ...snapshot,
    lifecycleState: 'PRE_MARKET_LOCK',
    standDownReason: null,
    context: { ...snapshot.context, hourlyDriftNote: null },
    fourGates: { barTimestamp: null, qualified: false, blockedByGate: null },
    guardrails: { ...snapshot.guardrails, consecutiveLosses: 0 }
  }
  return {
    instrument: instrumentLabel(snapshot.symbol),
    sessionLine: pageIdentity(snapshot).sessionLine,
    title: strategyTitle(snapshot.context.activePlaybookId),
    paragraphs: morningBody(frozen),
    rules: planRules(frozen),
    provenance: snapshot.provenance?.isProxy
      ? 'These prices come from a recorded replay session and stand in for the live contract.'
      : snapshot.provenance?.isReplay
        ? 'These prices come from a recorded replay session.'
        : 'Gamma here is a simple estimate.'
  }
}

export function nightlyNote(snapshot) {
  return morningNote(snapshot)
}

export function liveStatus(snapshot) {
  return statusBody(snapshot)
}
