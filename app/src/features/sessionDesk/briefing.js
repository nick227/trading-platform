import { BLOCK_COPY, PLAYBOOK_LABEL, PLAYBOOK_NAME, STAND_DOWN_LABEL, price } from './copy.js'
import { instrumentLabel } from './instruments.js'

function zoneOf(chart) {
  return `${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}`
}

function rangeOf(chart) {
  return `${price(chart.valueArea.val)}–${price(chart.valueArea.vah)}`
}

/** Paragraph 1: why this plan exists — uses yesterday’s range, not the metric strip. */
function contextParagraph(snapshot) {
  const name = snapshot.symbol ?? 'this market'
  const range = rangeOf(snapshot.chart)
  const playbook = snapshot.context.activePlaybookId

  if (playbook === 'failed_auction_reversal') {
    return (
      `Yesterday ${name} mostly traded between ${range}. When a breakout attempt stalls and price is pulled back toward that band, ` +
      `it often means the auction outside the range failed—so the clearer edge is a turn back into value rather than chasing the failed break.`
    )
  }
  if (playbook === 'value_reclaim_mean_reversion') {
    return (
      `Yesterday ${name} mostly traded between ${range}. A poke outside that band that starts to reclaim back inside usually marks a temporary excursion—` +
      `so today’s bias is to trade the reclaim toward the middle of yesterday’s range, not to chase the poke further away.`
    )
  }
  if (playbook === 'range_breakout_squeeze') {
    return (
      `Yesterday ${name} mostly traded between ${range}. If price is finally trying to leave that balance and hold outside it, ` +
      `the edge is continuation after acceptance—not fading the first push as if the range must persist.`
    )
  }
  return (
    `Yesterday ${name} mostly traded between ${range}, with most of the day’s business done near the middle of that band. ` +
    `When the early session still looks balanced like this, an early dip is more often a rotation inside the range than the start of a clean breakout—` +
    `so today’s bias is a bounce back toward that midpoint rather than chasing strength.`
  )
}

/** Paragraph 2: how to confirm and when to stop — no strip numbers repeated. */
function executionParagraph(snapshot) {
  const playbook = snapshot.context.activePlaybookId
  const habit = snapshot.guardrails.isMicroHabitMode
    ? ' Position size is reduced today so the priority stays on practicing the process.'
    : ''

  let confirm
  if (playbook === 'failed_auction_reversal') {
    confirm =
      'Before entering, wait for a 5-minute candle that tests the failed breakout area, rejects further extension, and closes back toward the prior range with solid participation—do not fade mid-candle while price is still accelerating.'
  } else if (playbook === 'value_reclaim_mean_reversion') {
    confirm =
      'Before entering, wait for a 5-minute candle that reclaims back into yesterday’s range and closes with solid participation—do not buy or sell the poke while price is still outside and unfinished.'
  } else if (playbook === 'range_breakout_squeeze') {
    confirm =
      'Before entering, wait for a 5-minute candle that holds outside yesterday’s range and closes with solid participation—do not chase the first tick of the break if acceptance is still unclear.'
  } else {
    confirm =
      'Before entering, wait for a 5-minute candle that rejects lower prices and closes higher with solid participation—buying in the middle of a falling candle is usually too early.'
  }

  return (
    `${confirm} ` +
    `If price breaks the plan’s invalidation level, or you reach the session loss limit, stand down for the rest of the watch window; ` +
    `protecting the process matters more than forcing a trade today.${habit}`
  )
}

function morningBody(snapshot) {
  return [contextParagraph(snapshot), executionParagraph(snapshot)]
}

function waitingStatus(snapshot) {
  const playbook = snapshot.context.activePlaybookId
  if (playbook === 'failed_auction_reversal') {
    return 'Still waiting for a 5-minute candle that rejects the failed breakout and closes back toward yesterday’s range with solid participation.'
  }
  if (playbook === 'value_reclaim_mean_reversion') {
    return 'Still waiting for a 5-minute candle that reclaims yesterday’s range and closes with solid participation.'
  }
  if (playbook === 'range_breakout_squeeze') {
    return 'Still waiting for a 5-minute candle that holds outside yesterday’s range with solid participation.'
  }
  return 'Still waiting for a 5-minute candle that rejects lower prices and closes higher with solid participation.'
}

export function strategyTitle(playbookId) {
  return PLAYBOOK_LABEL[playbookId] ?? 'Today’s plan'
}

export function strategyName(playbookId) {
  return PLAYBOOK_NAME[playbookId] ?? 'Desk playbook'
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

function statusBody(snapshot) {
  const { fourGates, lifecycleState, standDownReason } = snapshot
  if (lifecycleState === 'AUDITED') return 'This session is marked reviewed. The record below is locked.'
  if (lifecycleState === 'STAND_DOWN') return STAND_DOWN_LABEL[standDownReason]
  if (lifecycleState === 'ACTIVE_TRADE') return 'A trade is open. Manage it toward the plan target, and exit if the bounce stalls or invalidation breaks.'
  if (fourGates.qualified) return 'This 5-minute candle meets the plan criteria. You may log the trade when ready.'
  if (fourGates.blockedByGate) return BLOCK_COPY[fourGates.blockedByGate]
  return waitingStatus(snapshot)
}

/** Identity lines for the page header. Chart timeframe lives on the chart card. */
export function pageIdentity(snapshot) {
  return {
    instrument: instrumentLabel(snapshot.symbol),
    sessionLine: formatSessionDay(snapshot.sessionDate)
  }
}

/** Morning plan fields; optional playbookId overrides the session lock for desk previews. */
export function morningNote(snapshot, playbookId = snapshot.context.activePlaybookId) {
  const frozen = {
    ...snapshot,
    lifecycleState: 'PRE_MARKET_LOCK',
    standDownReason: null,
    context: { ...snapshot.context, activePlaybookId: playbookId, hourlyDriftNote: null },
    fourGates: { barTimestamp: null, qualified: false, blockedByGate: null },
    guardrails: { ...snapshot.guardrails, consecutiveLosses: 0 }
  }
  return {
    instrument: instrumentLabel(snapshot.symbol),
    sessionLine: pageIdentity(snapshot).sessionLine,
    title: strategyTitle(playbookId),
    playbook: strategyName(playbookId),
    paragraphs: morningBody(frozen),
    rules: planRules(frozen)
  }
}

export function nightlyNote(snapshot, playbookId) {
  return morningNote(snapshot, playbookId)
}

export function liveStatus(snapshot) {
  return statusBody(snapshot)
}
