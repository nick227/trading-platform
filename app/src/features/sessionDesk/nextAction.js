import { STAND_DOWN_LABEL } from './copy.js'

/** One immediate next-step line — no metric-strip numbers. */
export function nextActionLine(snapshot, playbookId = snapshot.context.activePlaybookId) {
  const { lifecycleState, fourGates, standDownReason } = snapshot
  const playbook = playbookId

  if (lifecycleState === 'AUDITED') {
    return 'Next action: Session reviewed — the record is locked.'
  }
  if (lifecycleState === 'STAND_DOWN') {
    return `Next action: ${STAND_DOWN_LABEL[standDownReason] ?? 'Session stood down — no new entries.'}`
  }
  if (lifecycleState === 'ACTIVE_TRADE') {
    return 'Next action: Manage the open trade toward the target; exit if the bounce stalls or invalidation breaks.'
  }
  if (fourGates.qualified) {
    return 'Next action: This 5-minute candle meets the plan — you may log the trade.'
  }
  if (fourGates.blockedByGate === 'PARTICIPATION') {
    return 'Next action: Volume was too light on that candle — wait for the next qualified setup.'
  }
  if (fourGates.blockedByGate === 'LOCATION') {
    return 'Next action: Price is outside the buy zone — wait for a close back inside before acting.'
  }
  if (fourGates.blockedByGate === 'REGIME') {
    return 'Next action: Structure no longer matches the morning plan — stand aside until balance returns.'
  }
  if (fourGates.blockedByGate === 'FLOW') {
    return 'Next action: Participation did not confirm — wait for a clearer 5-minute close.'
  }
  if (fourGates.blockedByGate === 'STAND_DOWN') {
    return 'Next action: New trades are closed for this session.'
  }

  if (playbook === 'failed_auction_reversal') {
    return 'Next action: Waiting for a 5-minute candle to reject the failed breakout and close back toward yesterday’s range with strong volume.'
  }
  if (playbook === 'value_reclaim_mean_reversion') {
    return 'Next action: Waiting for a 5-minute candle to reclaim yesterday’s range and close with strong volume.'
  }
  if (playbook === 'range_breakout_squeeze') {
    return 'Next action: Waiting for a 5-minute candle to hold outside yesterday’s range with strong volume.'
  }
  return 'Next action: Waiting for a 5-minute candle to dip into the buy zone with strong volume and close higher.'
}
