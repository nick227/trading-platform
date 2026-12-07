/** StandDownMachine. Dollar drawdown is not on the journal row, so it is not applied here. */

export function evaluateStandDown({
  consecutiveLosses,
  maxConsecutiveLosses,
  elapsedMinutes,
  sessionDurationMinutes,
  hasRuleViolation,
  manualStandDown = false
}) {
  if (consecutiveLosses >= maxConsecutiveLosses) {
    return { shouldStandDown: true, reason: 'MAX_CONSECUTIVE_LOSSES' }
  }
  if (elapsedMinutes >= sessionDurationMinutes) {
    return { shouldStandDown: true, reason: 'SESSION_CUTOFF' }
  }
  if (hasRuleViolation) return { shouldStandDown: true, reason: 'RULE_VIOLATION' }
  if (manualStandDown) return { shouldStandDown: true, reason: 'MANUAL' }
  return { shouldStandDown: false, reason: null }
}

export function applyJournalExit(state, trade) {
  if (trade.outcomeCategory === 'PROCESS_WIN') {
    return { consecutiveLosses: 0, hasRuleViolation: state.hasRuleViolation }
  }
  return {
    consecutiveLosses: state.consecutiveLosses + 1,
    hasRuleViolation: state.hasRuleViolation || trade.outcomeCategory === 'RULE_VIOLATION'
  }
}
