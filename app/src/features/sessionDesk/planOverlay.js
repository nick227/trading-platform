import { price } from './copy.js'

/** Proposal markers drawn over the live chart from the session plan levels. */
export function planOverlayLevels(chart) {
  if (!chart?.lockedZone || !chart?.valueArea || chart.hardInvalidation == null) return []
  return [
    {
      id: 'entry',
      tone: 'zone',
      label: 'Entry zone',
      value: `${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}`,
      hint: 'Where we want to act'
    },
    {
      id: 'mid',
      tone: 'mid',
      label: 'Target mid',
      value: price(chart.valueArea.poc),
      hint: 'First bounce objective'
    },
    {
      id: 'stop',
      tone: 'stop',
      label: 'Stop',
      value: price(chart.hardInvalidation),
      hint: 'Idea is wrong here'
    }
  ]
}
