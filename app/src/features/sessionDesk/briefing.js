import { BLOCK_COPY, PLAYBOOK_LABEL, STAND_DOWN_LABEL, price } from './copy.js'
import { instrumentLabel } from './instruments.js'

function zoneOf(chart) {
  return `${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}`
}

/** One imperative action line per playbook — exact levels in the sentence and strip. */
function actionLine(snapshot) {
  const zone = zoneOf(snapshot.chart)
  const stop = price(snapshot.chart.hardInvalidation)
  const mid = price(snapshot.chart.valueArea.poc)
  const vol = price(snapshot.guardrails.minFiveMinVolume)
  const playbook = snapshot.context.activePlaybookId
  if (playbook === 'failed_auction_reversal') {
    return `Wait for a 5m test of ${zone} with ≥${vol} volume and a reversal close; take profit near ${mid}; exit immediately below ${stop}.`
  }
  if (playbook === 'value_reclaim_mean_reversion') {
    return `Wait for a 5m reclaim of ${zone} with ≥${vol} volume; take profit near ${mid}; exit immediately below ${stop}.`
  }
  if (playbook === 'range_breakout_squeeze') {
    return `Wait for a 5m hold through ${zone} with ≥${vol} volume; take profit near ${mid}; exit immediately below ${stop}.`
  }
  return `Wait for a 5m dip into ${zone} with ≥${vol} volume and a higher close; take profit near ${mid}; exit immediately below ${stop}.`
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
  const habit = snapshot.guardrails.isMicroHabitMode
    ? ' Size is cut so this session practices the rules.'
    : ''
  return [`${actionLine(snapshot)}${habit}`]
}

function statusBody(snapshot) {
  const { fourGates, lifecycleState, standDownReason } = snapshot
  if (lifecycleState === 'AUDITED') return 'This session is marked reviewed. The record below is locked.'
  if (lifecycleState === 'STAND_DOWN') return STAND_DOWN_LABEL[standDownReason]
  if (lifecycleState === 'ACTIVE_TRADE') return 'A trade is open. Close it in R when the bounce stalls or the target is hit.'
  if (fourGates.qualified) return 'This 5-minute candle meets the plan. You may log the trade in R.'
  if (fourGates.blockedByGate) return BLOCK_COPY[fourGates.blockedByGate]
  return actionLine(snapshot)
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
