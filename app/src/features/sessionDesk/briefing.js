import { BLOCK_COPY, PLAYBOOK_LABEL, STAND_DOWN_LABEL, price } from './copy.js'
import { instrumentLabel } from './instruments.js'

/** Setup idea + trigger condition. Exact levels stay in the metric strip. */
const PLAN = {
  failed_auction_reversal: {
    idea: 'A breakout already stalled, so the bias is a turn back into the prior range rather than chasing the break.',
    wait: 'Act only when a 5-minute candle tests the entry zone with enough volume and reverses. If the stop breaks, stand down.'
  },
  value_reclaim_mean_reversion: {
    idea: 'Price poked outside the prior range and is trying to come back in. We trade the reclaim, not the poke.',
    wait: 'Act only when a 5-minute candle reclaims the entry zone with enough volume. If the stop breaks, stand down.'
  },
  range_breakout_squeeze: {
    idea: 'Price is trying to leave the prior range and hold outside it. We want continuation, not a fake-out.',
    wait: 'Act only when a 5-minute candle holds through the entry zone with enough volume. If price slips back through the stop, stand down.'
  },
  liquidity_sweep_fade: {
    idea: 'This is a bounce setup, not a trend chase: look for a dip that finds buyers and turns back toward the middle of yesterday’s range.',
    wait: 'Wait for a 5-minute candle to dip into the entry zone, print enough volume, and close higher. If the stop breaks, stand down for the session.'
  }
}

function zoneOf(chart) {
  return `${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}`
}

function rangeOf(chart) {
  return `${price(chart.valueArea.val)}–${price(chart.valueArea.vah)}`
}

export function strategyTitle(playbookId) {
  return PLAYBOOK_LABEL[playbookId] ?? 'Today’s plan'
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
    { label: 'Entry zone', value: zoneOf(chart) },
    { label: 'Stop', value: price(chart.hardInvalidation) },
    { label: 'Target mid', value: price(chart.valueArea.poc) },
    { label: 'Min volume', value: price(guardrails.minFiveMinVolume) },
    { label: 'Watch window', value: `${guardrails.sessionWindowMinutes}m` },
    { label: 'Max losses', value: String(guardrails.maxConsecutiveLosses) }
  ]
}

function morningBody(snapshot) {
  const name = snapshot.symbol ?? 'this market'
  const plan = PLAN[snapshot.context.activePlaybookId] ?? PLAN.liquidity_sweep_fade
  const habit = snapshot.guardrails.isMicroHabitMode
    ? ' Size is cut so this session practices the rules.'
    : ''
  return [
    `Today’s focus is ${name}. Yesterday mostly traded between ${rangeOf(snapshot.chart)}, with the midpoint near ${price(snapshot.chart.valueArea.poc)}. ${plan.idea}`,
    `${plan.wait}${habit}`
  ]
}

function statusBody(snapshot) {
  const { fourGates, lifecycleState, standDownReason } = snapshot
  if (lifecycleState === 'AUDITED') return 'This session is marked reviewed. The record below is locked.'
  if (lifecycleState === 'STAND_DOWN') return STAND_DOWN_LABEL[standDownReason]
  if (lifecycleState === 'ACTIVE_TRADE') return 'A trade is open. Close it in R when the bounce stalls or the target is hit.'
  if (fourGates.qualified) return 'This 5-minute candle meets the plan. You may log the trade in R.'
  if (fourGates.blockedByGate) return BLOCK_COPY[fourGates.blockedByGate]
  return (PLAN[snapshot.context.activePlaybookId] ?? PLAN.liquidity_sweep_fade).wait
}

/** Identity lines for the page header. No strategy prescription here. */
export function pageIdentity(snapshot) {
  const day = formatSessionDay(snapshot.sessionDate)
  const chart = snapshot.timeframe === '1h' ? 'Hourly chart' : '5-minute chart'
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
      ? 'Levels come from a recorded practice session that stands in for the live contract.'
      : snapshot.provenance?.isReplay
        ? 'Levels come from a recorded practice session.'
        : null
  }
}

export function nightlyNote(snapshot) {
  return morningNote(snapshot)
}

export function liveStatus(snapshot) {
  return statusBody(snapshot)
}
