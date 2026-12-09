import { standDownWhyNow } from './nextAction.js'

/** Timestamped session updates from stored gates + lifecycle. No conversational filler. */
export function dayHelperLines(snapshot, gates, skipped = []) {
  const lines = []
  let entered = false
  for (const gate of gates ?? []) {
    if (gate.cadence === 'FIVE_MIN' && gate.location && !entered) {
      entered = true
      lines.push({
        id: `zone-${gate.barTimestamp}`,
        at: gate.barTimestamp,
        text: 'Zone entry · price closed inside entry zone'
      })
    }
    if (gate.blockReason === 'PARTICIPATION') {
      lines.push({
        id: `volume-${gate.barTimestamp}`,
        at: gate.barTimestamp,
        text: 'Volume fail · below min participation — setup skipped'
      })
    }
    if (gate.blockReason === 'FLOW') {
      lines.push({
        id: `flow-${gate.barTimestamp}`,
        at: gate.barTimestamp,
        text: 'Confirmation fail · flow did not confirm — setup skipped'
      })
    }
    if (gate.overallStatus === 'PASS') {
      lines.push({
        id: `pass-${gate.barTimestamp}`,
        at: gate.barTimestamp,
        text: 'Confirmation · all setup evaluation criteria passed'
      })
    }
    if (gate.cadence === 'HOURLY' && gate.blockReason === 'REGIME' && snapshot.context.hourlyDriftNote) {
      lines.push({
        id: `drift-${gate.barTimestamp}`,
        at: gate.barTimestamp,
        text: 'Hourly drift · price stalled back inside yesterday’s range'
      })
    }
  }

  for (const skip of skipped) {
    if (Number(skip.hypotheticalR) === -1) {
      lines.push({
        id: `stop-${skip.candidatePlaybook}`,
        at: null,
        text: 'Stop invalidated · hypothetical −1R on skipped setup'
      })
    }
  }

  if (snapshot.standDownReason) {
    lines.push({
      id: 'stand-down',
      at: snapshot.chart?.bars?.find(bar => bar.isBarUnderReview)?.timestamp
        ?? snapshot.fourGates?.barTimestamp
        ?? null,
      text: standDownWhyNow(snapshot)
    })
  }
  return lines
}
