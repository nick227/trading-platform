import { BLOCK_COPY, PLAYBOOK_LABEL, STAND_DOWN_LABEL, price } from './copy.js'
import { instrumentLabel } from './instruments.js'
import { dataSources, payoffGeometry } from './setupTelemetry.js'

/** One plain-English plan per playbook: what we want, what we wait for, when we quit. */
const PLAN = {
  failed_auction_reversal: {
    idea: 'A breakout already stalled. We are looking to trade back into the prior range, not chase the break.',
    wait: (zone, vol, stop) =>
      `Wait for a 5-minute candle to test ${zone} with at least ${vol} contracts and reverse. If price pushes through ${stop}, stand down — the reversal failed.`
  },
  value_reclaim_mean_reversion: {
    idea: 'Price poked outside yesterday’s range and is trying to come back in. We only trade the reclaim, not the poke.',
    wait: (zone, vol, stop) =>
      `Wait for a 5-minute candle to reclaim ${zone} with at least ${vol} contracts. If price falls back through ${stop}, the reclaim is dead.`
  },
  range_breakout_squeeze: {
    idea: 'The market is trying to leave yesterday’s range and hold outside it. We want continuation, not a fake-out.',
    wait: (zone, vol, stop) =>
      `Wait for a 5-minute candle to hold through ${zone} with at least ${vol} contracts. If price slips back under ${stop}, the breakout failed.`
  },
  liquidity_sweep_fade: {
    idea: 'We are not chasing a trend. We want a dip into the green entry zone, then a bounce back toward the middle of yesterday’s range.',
    wait: (zone, vol, stop) =>
      `Wait for a 5-minute candle to trade into ${zone}, print at least ${vol} contracts, and close higher. If price breaks ${stop}, the bounce idea is wrong — stop for the session.`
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
    { label: 'Stop if wrong', value: price(chart.hardInvalidation) },
    { label: 'Min volume', value: price(guardrails.minFiveMinVolume) },
    { label: 'Watch window', value: `${guardrails.sessionWindowMinutes} minutes` },
    { label: 'Quit after', value: `${guardrails.maxConsecutiveLosses} losses` },
    { label: 'Payoff geometry', value: payoffGeometry(chart) }
  ]
}

function morningBody(snapshot) {
  const { chart, context, guardrails } = snapshot
  const name = snapshot.symbol ?? 'this market'
  const zone = zoneOf(chart)
  const stop = price(chart.hardInvalidation)
  const plan = PLAN[context.activePlaybookId] ?? PLAN.liquidity_sweep_fade
  const habit = guardrails.isMicroHabitMode
    ? ' Size is cut so this session is about following the rules, not maxing size.'
    : ''
  return [
    `Today’s focus is ${name}. Yesterday it mostly traded between ${rangeOf(chart)}, with the middle near ${price(chart.valueArea.poc)}. ${plan.idea} On the chart, green is the entry zone (${zone}) and red is the stop (${stop}).`,
    `${plan.wait(zone, price(guardrails.minFiveMinVolume), stop)}${habit}`
  ]
}

function statusBody(snapshot) {
  const { chart, context, fourGates, lifecycleState, standDownReason, guardrails } = snapshot
  const zone = zoneOf(chart)
  const vol = price(guardrails.minFiveMinVolume)
  const stop = price(chart.hardInvalidation)
  if (lifecycleState === 'AUDITED') return 'This session is marked reviewed. The record below is locked.'
  if (lifecycleState === 'STAND_DOWN') return STAND_DOWN_LABEL[standDownReason]
  if (lifecycleState === 'ACTIVE_TRADE') return 'A trade is open. Close it in R when the bounce stalls or the target is hit.'
  if (fourGates.qualified) return 'This 5-minute candle meets the plan. You may log the trade in R.'
  if (fourGates.blockedByGate) return BLOCK_COPY[fourGates.blockedByGate]
  return (PLAN[context.activePlaybookId] ?? PLAN.liquidity_sweep_fade).wait(zone, vol, stop)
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
    sources: dataSources(frozen),
    rules: planRules(frozen),
    provenance: snapshot.provenance?.isProxy
      ? 'Prices below come from a recorded practice session that stands in for the live contract.'
      : snapshot.provenance?.isReplay
        ? 'Prices below come from a recorded practice session.'
        : 'Gamma here is a simple estimate.'
  }
}

export function nightlyNote(snapshot) {
  return morningNote(snapshot)
}

export function liveStatus(snapshot) {
  return statusBody(snapshot)
}
