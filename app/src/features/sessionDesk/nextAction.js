import { STAND_DOWN_LABEL } from './copy.js'

/** Immediate status line above the metric strip — no label prefix, no strip numbers. */
export function nextActionLine(snapshot, playbookId = snapshot.context.activePlaybookId) {
  const { lifecycleState, fourGates, standDownReason } = snapshot
  const playbook = playbookId

  if (lifecycleState === 'AUDITED') {
    return 'Session reviewed — the record is locked.'
  }
  if (lifecycleState === 'STAND_DOWN') {
    return STAND_DOWN_LABEL[standDownReason] ?? 'Session stood down — no new entries.'
  }
  if (lifecycleState === 'ACTIVE_TRADE') {
    return 'Manage the open trade toward the target; exit if the bounce stalls or invalidation breaks.'
  }
  if (fourGates.qualified) {
    return 'This 5-minute candle meets the plan — you may log the trade.'
  }
  if (fourGates.blockedByGate === 'PARTICIPATION') {
    return 'Volume was too light on that candle — wait for the next qualified setup.'
  }
  if (fourGates.blockedByGate === 'LOCATION') {
    return 'Price is outside the buy zone — wait for a close back inside before acting.'
  }
  if (fourGates.blockedByGate === 'REGIME') {
    return 'Structure no longer matches this plan — stand aside until balance returns.'
  }
  if (fourGates.blockedByGate === 'FLOW') {
    return 'Participation did not confirm — wait for a clearer 5-minute close.'
  }
  if (fourGates.blockedByGate === 'STAND_DOWN') {
    return 'New trades are closed for this session.'
  }

  if (playbook === 'failed_auction_reversal') {
    return 'Waiting for a 5-minute candle to reject the failed breakout and close back toward yesterday’s range with strong volume.'
  }
  if (playbook === 'value_reclaim_mean_reversion') {
    return 'Waiting for a 5-minute candle to reclaim yesterday’s range and close with strong volume.'
  }
  if (playbook === 'range_breakout_squeeze') {
    return 'Waiting for a 5-minute candle to hold outside yesterday’s range with strong volume.'
  }
  return 'Waiting for a 5-minute candle to dip into the buy zone with strong volume and close higher.'
}
