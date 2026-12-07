import { price } from './copy.js'

/** Compact plan levels for the chart card notes strip. */
export function planNoteLevels(chart) {
  if (!chart?.lockedZone || !chart?.valueArea || chart.hardInvalidation == null) return []
  return [
    { id: 'entry', label: 'Entry zone', value: `${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}` },
    { id: 'mid', label: 'Target mid', value: price(chart.valueArea.poc) },
    { id: 'stop', label: 'Stop', value: price(chart.hardInvalidation) }
  ]
}

/** Plain practice-date note when live candles sit next to recorded plan levels. */
export function practiceLevelsNote(sessionDate, isReplay) {
  if (!isReplay || !sessionDate) return null
  const day = new Date(`${sessionDate}T12:00:00.000Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  })
  return `Practice session levels (${day}) shown below against current live market prices.`
}

export const CHART_REFERENCE = 'Current intraday price action for reference against the Morning Plan below.'
