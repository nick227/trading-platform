import { BLOCK_COPY, STAND_DOWN_LABEL, price } from './copy.js'

const SETUP = {
  failed_auction_reversal: 'Failed-Auction Reversal',
  value_reclaim_mean_reversion: 'Value-Area Reclaim',
  range_breakout_squeeze: 'Range Breakout',
  liquidity_sweep_fade: 'Liquidity-Sweep Fade'
}

const CONTEXT = {
  value_up: 'Value migrating higher',
  value_down: 'Value migrating lower',
  balanced: 'Balanced value'
}

const GAMMA = {
  negative_gamma: 'negative gamma favors extension once a move starts; wait for the pullback into the zone',
  positive_gamma: 'positive gamma favors fades; expect failed breakouts to snap back',
  neutral: 'near gamma flip; expect rotation and mean reversion rather than breakout follow-through'
}

const PLAN = {
  failed_auction_reversal: (zone, dead) => `Failed-auction reversal into ${zone}, looking for a reclaim after the flush. Invalidated below ${dead}.`,
  value_reclaim_mean_reversion: (zone, dead) => `Value-area reclaim into ${zone}, looking for a failed push that comes back through the band. Invalidated below ${dead}.`,
  range_breakout_squeeze: (zone, dead) => `Range breakout through ${zone}, looking for acceptance outside balance. Invalidated below ${dead}.`,
  liquidity_sweep_fade: (zone, dead) => `Liquidity-sweep fade into ${zone}, looking for rejection back inside the band. Invalidated below ${dead}.`
}

const WATCHING = {
  failed_auction_reversal: (zone, dead) => `Watching for a failed breakdown into ${zone} · Hard stop at ${dead}`,
  value_reclaim_mean_reversion: (zone, dead) => `Watching for a failed push that reclaims ${zone} · Hard stop at ${dead}`,
  range_breakout_squeeze: (zone, dead) => `Watching for acceptance through ${zone} · Hard stop at ${dead}`,
  liquidity_sweep_fade: (zone, dead) => `Watching for a sweep and rejection back inside ${zone} · Hard stop at ${dead}`
}

function zoneOf(chart) {
  return `${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}`
}

function callFor(snapshot) {
  const { chart, context, fourGates, lifecycleState, standDownReason } = snapshot
  const zone = zoneOf(chart)
  if (lifecycleState === 'AUDITED') return 'Session reviewed. The record below is what was stored.'
  if (lifecycleState === 'STAND_DOWN') return STAND_DOWN_LABEL[standDownReason]
  const drift = context.hourlyDriftNote ? ` ${context.hourlyDriftNote}` : ''
  if (lifecycleState === 'PRE_MARKET_LOCK' || !fourGates.barTimestamp) {
    return `Wait for price to test and reject the ${zone} zone before acting.${drift}`
  }
  if (lifecycleState === 'ACTIVE_TRADE') return `A trade is open. Close it in R when the move stalls or the target is hit.${drift}`
  if (fourGates.qualified) return `This bar qualifies. You may log the trade in R.${drift}`
  if (fourGates.blockedByGate) return `${BLOCK_COPY[fourGates.blockedByGate]}${drift}`
  return `Wait for price to test and reject the ${zone} zone before acting.${drift}`
}

/** The morning note. Four points, in this order. */
export function morningNote(snapshot) {
  const { chart, context, guardrails, provenance } = snapshot
  const zone = zoneOf(chart)
  const dead = price(chart.hardInvalidation)
  const setup = SETUP[context.activePlaybookId] ?? 'Session setup'
  const levels = `VAH ${price(chart.valueArea.vah)} · POC ${price(chart.valueArea.poc)} · VAL ${price(chart.valueArea.val)}`
  const habit = guardrails.isMicroHabitMode ? ' Size is cut so the session practices the rules.' : ''
  const source = provenance.isProxy
    ? 'Replay session · Proxy prices · Approximate gamma'
    : provenance.isReplay
      ? 'Replay session · Approximate gamma'
      : 'Approximate gamma'
  return {
    purpose: {
      title: `${setup} · ${zone} Zone`,
      watching: (WATCHING[context.activePlaybookId] ?? ((z, d) => `Watching ${z} · Hard stop at ${d}`))(zone, dead)
    },
    sit: `${CONTEXT[context.structureState]} (${levels}); ${GAMMA[context.volatilityState]}.`,
    plan: PLAN[context.activePlaybookId]?.(zone, dead) ?? `Setup into ${zone}. Invalidated below ${dead}.`,
    call: callFor(snapshot),
    guardrails: `Max ${guardrails.maxConsecutiveLosses} losses (${guardrails.consecutiveLosses} used) · ${guardrails.sessionWindowMinutes}-minute session window · ${price(guardrails.minFiveMinVolume)}-contract minimum bar volume.${habit}`,
    provenance: source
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
