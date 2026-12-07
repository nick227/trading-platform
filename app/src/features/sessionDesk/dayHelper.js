import { BLOCK_COPY, STAND_DOWN_LABEL } from './copy.js'

/** One line per stored transition. The gate row is the decision; this only reads it. */
export function dayHelperLines(snapshot, gates) {
  const lines = []
  let entered = false
  for (const gate of gates ?? []) {
    if (gate.cadence === 'FIVE_MIN' && gate.location && !entered) {
      entered = true
      lines.push({ id: `zone-${gate.barTimestamp}`, at: gate.barTimestamp, text: 'Price closed inside the target zone.' })
    }
    if (gate.blockReason === 'PARTICIPATION') {
      lines.push({
        id: `volume-${gate.barTimestamp}`,
        at: gate.barTimestamp,
        text: 'Volume on that five-minute bar stayed below the session floor, so the setup was skipped.'
      })
    }
    if (gate.cadence === 'HOURLY' && gate.blockReason === 'REGIME' && snapshot.context.hourlyDriftNote) {
      lines.push({
        id: `drift-${gate.barTimestamp}`,
        at: gate.barTimestamp,
        text: 'The locked plan stayed in place. Price stalled back inside the value area on the hourly check-in.'
      })
    }
  }
  if (snapshot.standDownReason) {
    lines.push({
      id: 'stand-down',
      at: snapshot.chart?.bars?.find(bar => bar.isBarUnderReview)?.timestamp ?? null,
      text: STAND_DOWN_LABEL[snapshot.standDownReason]
    })
  }
  return lines
}
