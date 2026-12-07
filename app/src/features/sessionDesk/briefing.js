import { BLOCK_COPY, STAND_DOWN_LABEL, price } from './copy.js'

const SIT = {
  value_up: 'Value is migrating higher. Do not chase; wait for the pullback.',
  value_down: 'Value is migrating lower. Do not chase; wait for the rally into the zone.',
  balanced: 'Value is balanced. Price is rotating inside the prior value area.'
}

const GAMMA = {
  negative_gamma: 'Gamma is negative, so a move that gets going tends to extend.',
  positive_gamma: 'Gamma is positive, so pushes tend to fade and breakouts fail.',
  neutral: 'Gamma sits near the flip, so structure and participation decide.'
}

const PLAN = {
  failed_auction_reversal: (zone, dead) => `The plan is a failed-auction reversal. Wait for price in ${zone}. The idea is dead through ${dead}.`,
  value_reclaim_mean_reversion: (zone, dead) => `The plan is a value-area reclaim. Wait for a failed push that comes back through ${zone}. The idea is dead through ${dead}.`,
  range_breakout_squeeze: (zone, dead) => `The plan is a range breakout. Wait for price to leave balance and hold ${zone}. The idea is dead through ${dead}.`,
  liquidity_sweep_fade: (zone, dead) => `The plan is a liquidity-sweep fade. Wait for a sweep that rejects back through ${zone}. The idea is dead through ${dead}.`
}

function callFor(snapshot) {
  const { context, fourGates, lifecycleState, standDownReason } = snapshot
  if (lifecycleState === 'AUDITED') return 'The session is reviewed. The record below is what was stored.'
  if (lifecycleState === 'STAND_DOWN') return STAND_DOWN_LABEL[standDownReason]
  const drift = context.hourlyDriftNote ? ` ${context.hourlyDriftNote}` : ''
  if (lifecycleState === 'PRE_MARKET_LOCK') return 'Lock this plan before price is moving. Standing aside is the default.'
  if (lifecycleState === 'ACTIVE_TRADE') return `A trade is open. Close it in R when the move stalls or the target is hit.${drift}`
  if (!fourGates.barTimestamp) return `Standing aside until a close lands inside the zone.${drift}`
  if (fourGates.qualified) return `This bar qualifies. You may log the trade in R.${drift}`
  if (fourGates.blockedByGate) return `${BLOCK_COPY[fourGates.blockedByGate]}${drift}`
  return `Standing aside.${drift}`
}

/** The morning note. Four sentences, in this order. */
export function morningNote(snapshot) {
  const { chart, context, guardrails, provenance } = snapshot
  const zone = `${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}`
  const dead = price(chart.hardInvalidation)
  const plan = PLAN[context.activePlaybookId]?.(zone, dead)
    ?? `The plan uses ${zone}. The idea is dead through ${dead}.`
  const habit = guardrails.isMicroHabitMode ? ' Size is cut so the session practices the rules.' : ''
  const source = provenance.isProxy
    ? 'Recorded session. Prices stand in for the live contract. Gamma here is a simple estimate.'
    : 'Recorded session. Gamma here is a simple estimate.'
  return {
    sit: `${SIT[context.structureState]} ${GAMMA[context.volatilityState]} Value area high ${price(chart.valueArea.vah)}, point of control ${price(chart.valueArea.poc)}, value area low ${price(chart.valueArea.val)}.`,
    plan,
    call: callFor(snapshot),
    guardrails: `Stop after ${guardrails.maxConsecutiveLosses} losses in a row (${guardrails.consecutiveLosses} so far). The window is ${guardrails.sessionWindowMinutes} minutes. Skip a five-minute bar under ${price(guardrails.minFiveMinVolume)} contracts.${habit}`,
    provenance: provenance.isReplay ? source : 'Gamma here is a simple estimate.'
  }
}

/** The note written once, before any bar is stepped. Later calls do not rewrite it. */
export function nightlyNote(snapshot) {
  return morningNote({
    ...snapshot,
    lifecycleState: 'PRE_MARKET_LOCK',
    standDownReason: null,
    context: { ...snapshot.context, hourlyDriftNote: null },
    fourGates: { barTimestamp: null, qualified: false, blockedByGate: null },
    guardrails: { ...snapshot.guardrails, consecutiveLosses: 0 }
  })
}
