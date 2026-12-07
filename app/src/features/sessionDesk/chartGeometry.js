import { price } from './copy.js'

/** Plot is a 100×380 user space. The 104px spine is HTML, so 1 y-unit is 1px. */
export const CHART = {
  plotWidth: 100,
  height: 380,
  plotTop: 24,
  plotBottom: 356,
  spine: 104,
  pillGap: 20
}

function boundsOf(chart) {
  const prices = chart.bars.flatMap(bar => [bar.high, bar.low]).concat([
    chart.valueArea.vah, chart.valueArea.poc, chart.valueArea.val,
    chart.lockedZone.low, chart.lockedZone.high, chart.hardInvalidation
  ]).filter(value => Number.isFinite(value))
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  const pad = (max - min) * 0.08 || 1
  return { min: min - pad, max: max + pad }
}

function yOf(value, bounds) {
  const span = CHART.plotBottom - CHART.plotTop
  return CHART.plotTop + (bounds.max - value) / (bounds.max - bounds.min) * span
}

/** Sort top to bottom and keep price pills at least 20px apart. */
export function placePills(levels, gap = CHART.pillGap) {
  const sorted = [...levels].sort((a, b) => a.lineY - b.lineY)
  let previous = -Infinity
  return sorted.map(level => {
    const labelY = level.lineY - previous < gap ? previous + gap : level.lineY
    previous = labelY
    return { ...level, labelY, nudged: labelY !== level.lineY }
  })
}

export function layoutChart(chart) {
  const bounds = boundsOf(chart)
  const y = value => yOf(value, bounds)
  const levels = placePills([
    { id: 'vah', price: chart.valueArea.vah, name: 'Yesterday high', role: 'HIGH', tone: 'value' },
    { id: 'poc', price: chart.valueArea.poc, name: 'Target mid', role: 'MID', tone: 'poc' },
    { id: 'val', price: chart.valueArea.val, name: 'Yesterday low', role: 'LOW', tone: 'value' },
    { id: 'zone-high', price: chart.lockedZone.high, name: 'Entry zone high', role: 'ENTRY', tone: 'zone' },
    { id: 'zone-low', price: chart.lockedZone.low, name: 'Entry zone low', role: 'ENTRY', tone: 'zone' },
    { id: 'invalid', price: chart.hardInvalidation, name: 'Stop', role: 'STOP', tone: 'invalid' }
  ].map(level => ({ ...level, lineY: y(level.price), tag: price(level.price) })))

  const slot = CHART.plotWidth / Math.max(chart.bars.length, 1)
  const body = Math.min(4, Math.max(1.2, slot * 0.45))
  const bars = chart.bars.map((bar, index) => {
    const x = slot * (index + 0.5)
    const open = y(bar.open)
    const close = y(bar.close)
    return {
      ...bar,
      x,
      slot,
      highY: y(bar.high),
      lowY: y(bar.low),
      bodyY: Math.min(open, close),
      bodyH: Math.max(1.5, Math.abs(close - open)),
      body,
      up: bar.close >= bar.open,
      axisLabel: bar.isBarUnderReview || index === chart.bars.length - 1 ? 'Latest' : `Bar ${index + 1}`
    }
  })
  const zoneTop = y(chart.lockedZone.high)
  const zoneBottom = y(chart.lockedZone.low)
  const span = CHART.plotBottom - CHART.plotTop
  return {
    levels,
    bars,
    grid: [0.2, 0.4, 0.6, 0.8].map(step => CHART.plotTop + span * step),
    zone: { y: Math.min(zoneTop, zoneBottom), height: Math.max(2, Math.abs(zoneBottom - zoneTop)) }
  }
}

export function overlayLegend(chart) {
  return [
    { tone: 'zone', label: `Entry ${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}` },
    { tone: 'poc', label: `Mid ${price(chart.valueArea.poc)}` },
    { tone: 'invalid', label: `Stop ${price(chart.hardInvalidation)}` }
  ]
}
