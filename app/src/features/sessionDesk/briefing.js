import { BLOCK_COPY, PLAYBOOK_LABEL, STAND_DOWN_LABEL, price } from './copy.js'

const INSTRUMENT = {
  MNQ: 'MNQ · Micro E-mini Nasdaq-100 Futures'
}

const MEANING = {
  failed_auction_reversal: 'Reversal back inside the range after a stalled breakout',
  value_reclaim_mean_reversion: 'Failed push that comes back through value',
  range_breakout_squeeze: 'Acceptance outside balance that holds',
  liquidity_sweep_fade: "Mean-reversion pullback inside yesterday's range"
}

const RULE = {
  failed_auction_reversal: (zone, stop) => `Waiting for a flush into ${zone} that reclaims higher · Stop below ${stop}`,
  value_reclaim_mean_reversion: (zone, stop) => `Waiting for a failed push that comes back through ${zone} · Stop below ${stop}`,
  range_breakout_squeeze: (zone, stop) => `Waiting for acceptance through ${zone} that holds · Stop below ${stop}`,
  liquidity_sweep_fade: (zone, stop) => `Waiting for a dip into ${zone} that rejects higher · Stop below ${stop}`
}

const WAIT = {
  failed_auction_reversal: (zone, vol) => `Waiting for a 5m bar to test ${zone} with at least ${vol} contracts`,
  value_reclaim_mean_reversion: (zone, vol) => `Waiting for a 5m bar to reclaim ${zone} with at least ${vol} contracts`,
  range_breakout_squeeze: (zone, vol) => `Waiting for a 5m bar to hold through ${zone} with at least ${vol} contracts`,
  liquidity_sweep_fade: (zone, vol) => `Waiting for a 5m bar to test ${zone} with at least ${vol} contracts`
}

function zoneOf(chart) {
  return `${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}`
}

function rangeOf(chart) {
  return `${price(chart.valueArea.val)}–${price(chart.valueArea.vah)}`
}

function instrumentOf(snapshot) {
  return INSTRUMENT[snapshot.symbol] ?? (snapshot.symbol ? `${snapshot.symbol}` : 'Instrument')
}

function sessionLine(snapshot) {
  const day = snapshot.sessionDate
    ? new Date(`${snapshot.sessionDate}T12:00:00.000Z`).toLocaleDateString('en-US', {
      weekday: 'long', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
    })
    : 'Session date pending'
  const bars = snapshot.timeframe === '1h' ? 'Hourly Bars' : '5-Minute Bars'
  return `${day} · ${bars} · Single-Instrument Session`
}

function summaryFor(snapshot) {
  const { chart, context } = snapshot
  const name = PLAYBOOK_LABEL[context.activePlaybookId] ?? 'Session setup'
  const meaning = MEANING[context.activePlaybookId] ?? 'Named setup for this session'
  const zone = zoneOf(chart)
  const stop = price(chart.hardInvalidation)
  const symbol = snapshot.symbol ?? 'Price'
  return `${symbol} is working inside ${rangeOf(chart)} (midpoint ${price(chart.valueArea.poc)}). ${name}: ${meaning}. Play the ${zone} band; stop below ${stop}.`
}

function statusFor(snapshot) {
  const { chart, context, fourGates, lifecycleState, standDownReason, guardrails } = snapshot
  const zone = zoneOf(chart)
  const vol = price(guardrails.minFiveMinVolume)
  if (lifecycleState === 'AUDITED') return 'Session reviewed. The record below is what was stored.'
  if (lifecycleState === 'STAND_DOWN') return STAND_DOWN_LABEL[standDownReason]
  const drift = context.hourlyDriftNote ? ` ${context.hourlyDriftNote}` : ''
  if (lifecycleState === 'ACTIVE_TRADE') return `A trade is open. Close it in R when the move stalls or the target is hit.${drift}`
  if (fourGates.qualified) return `This bar qualifies. You may log the trade in R.${drift}`
  if (fourGates.blockedByGate) return `${BLOCK_COPY[fourGates.blockedByGate]}${drift}`
  const wait = WAIT[context.activePlaybookId] ?? WAIT.liquidity_sweep_fade
  return `${wait(zone, vol)}.${drift}`
}

/** Plain-English morning brief from fixed snapshot fields. */
export function morningNote(snapshot) {
  const { chart, context, guardrails, provenance } = snapshot
  const zone = zoneOf(chart)
  const stop = price(chart.hardInvalidation)
  const name = PLAYBOOK_LABEL[context.activePlaybookId] ?? 'Session setup'
  const rule = (RULE[context.activePlaybookId] ?? RULE.liquidity_sweep_fade)(zone, stop)
  const habit = guardrails.isMicroHabitMode ? ' Size is cut so the session practices the rules.' : ''
  const source = provenance.isProxy
    ? 'Replay session · Proxy prices · Approximate gamma'
    : provenance.isReplay
      ? 'Replay session · Approximate gamma'
      : 'Approximate gamma'
  return {
    instrument: instrumentOf(snapshot),
    sessionLine: sessionLine(snapshot),
    strategy: { name, rule },
    summary: summaryFor(snapshot),
    status: statusFor(snapshot),
    guardrails: `Max ${guardrails.maxConsecutiveLosses} losses · ${guardrails.sessionWindowMinutes}m window · ${price(guardrails.minFiveMinVolume)}-contract minimum${habit}`,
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
