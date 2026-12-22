// Month calendar dots: P&L (up / down) and L8 process (rules followed) modes, and the cell labels.

export function dayDot(d) {
  if (!d.isSession) return null
  if (d.isPast || d.isToday) {
    if (d.realizedPnlCents > 0) return 'up'
    if (d.realizedPnlCents < 0) return 'down'
    if (d.ideas > 0 || d.trades > 0) return 'hollow'
    return null
  }
  return d.trades > 0 ? 'planned' : null
}

// L8 process dots: whether the day followed the rules, never whether it made money.
const PROCESS_DOT = { clean: 'p-clean', minor_slip: 'p-slip', rule_break: 'p-break', disciplined_wait: 'p-wait', missed_trigger: 'p-missed', inactive: 'p-idle', future_planned: 'p-future' }
export function processDot(d) {
  return d.isSession && d.processState ? PROCESS_DOT[d.processState] ?? null : null
}
/** The cell's label and hover text: the server's one-line tooltip for the active mode. */
export function dayLabel(d, mode) {
  const tip = mode === 'pnl' ? d.tooltipPnl : d.tooltipProcess
  const base = `${d.date}${d.isSession ? '' : ' (market closed)'}${d.earlyClose ? ' (half day)' : ''}`
  return tip ? `${tip}${d.earlyClose ? ' · half day' : ''}` : base
}
