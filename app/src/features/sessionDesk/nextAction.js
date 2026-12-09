import { STAND_DOWN_LABEL } from './copy.js'

function clockEt(iso) {
  if (!iso) return null
  return new Date(iso).toLocaleTimeString('en-US', {
    hour: 'numeric', minute: '2-digit', hour12: false, timeZone: 'America/New_York'
  })
}

function standDownStamp(snapshot) {
  return snapshot.fourGates?.barTimestamp
    ?? snapshot.chart?.bars?.find(bar => bar.isBarUnderReview)?.timestamp
    ?? null
}

function lastGateTag(snapshot) {
  const gate = snapshot.fourGates?.blockedByGate
  if (!gate || gate === 'STAND_DOWN') return null
  return gate.replaceAll('_', ' ')
}

/** Direct walk-away line: trigger + optional last gate + time. */
export function standDownWhyNow(snapshot) {
  const { standDownReason, guardrails } = snapshot
  const time = clockEt(standDownStamp(snapshot))
  let trigger = STAND_DOWN_LABEL[standDownReason] ?? 'Session stood down'
  if (standDownReason === 'MAX_CONSECUTIVE_LOSSES') {
    trigger = `Max losses ${guardrails.consecutiveLosses}/${guardrails.maxConsecutiveLosses}`
  } else if (standDownReason === 'SESSION_CUTOFF') {
    trigger = 'Watch window closed'
  } else if (standDownReason === 'RULE_VIOLATION') {
    trigger = 'Rule violation'
  } else if (standDownReason === 'MANUAL') {
    trigger = 'Manual stand-down'
  }
  const parts = ['Session ended', trigger]
  const gate = lastGateTag(snapshot)
  if (gate) parts.push(gate)
  if (time) parts.push(`${time} ET`)
  return parts.join(' · ')
}

function waitLine(playbookId) {
  if (playbookId === 'failed_auction_reversal') {
    return 'LOCATION · wait for zone rejection close + min volume + confirmation'
  }
  if (playbookId === 'value_reclaim_mean_reversion') {
    return 'LOCATION · wait for reclaim close into range + min volume + confirmation'
  }
  if (playbookId === 'range_breakout_squeeze') {
    return 'LOCATION · wait for hold outside range + min volume + confirmation'
  }
  return 'LOCATION · wait for zone entry close + min volume + confirmation'
}

/** Immediate status line above the metric strip — no label prefix, no strip numbers. */
export function nextActionLine(snapshot, playbookId = snapshot.context.activePlaybookId) {
  const { lifecycleState, fourGates } = snapshot

  if (lifecycleState === 'AUDITED') {
    return 'Session reviewed — the record is locked.'
  }
  if (lifecycleState === 'STAND_DOWN') {
    return standDownWhyNow(snapshot)
  }
  if (lifecycleState === 'ACTIVE_TRADE') {
    return 'ACTIVE_TRADE · manage to target; exit if invalidation breaks'
  }
  if (fourGates.qualified) {
    return 'FLOW · gates passed — log the trade when ready'
  }
  if (fourGates.blockedByGate === 'PARTICIPATION') {
    return 'PARTICIPATION · volume below min — wait for next candle with confirmation'
  }
  if (fourGates.blockedByGate === 'LOCATION') {
    return 'LOCATION · outside entry zone — wait for close back inside + min volume + confirmation'
  }
  if (fourGates.blockedByGate === 'REGIME') {
    return 'REGIME · structure mismatch — stand aside until plan regime returns'
  }
  if (fourGates.blockedByGate === 'FLOW') {
    return 'FLOW · no confirmation close — wait for clearer 5-minute participation'
  }
  if (fourGates.blockedByGate === 'STAND_DOWN') {
    return standDownWhyNow({ ...snapshot, lifecycleState: 'STAND_DOWN' })
  }

  return waitLine(playbookId)
}
