import { price } from './copy.js'

export const CHART = {
  width: 960,
  height: 360,
  plotLeft: 12,
  plotRight: 620,
  plotTop: 18,
  plotBottom: 324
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

function stagger(levels) {
  const sorted = [...levels].sort((a, b) => a.lineY - b.lineY)
  let last = CHART.plotTop
  return sorted.map(level => {
    const labelY = Math.min(CHART.plotBottom, Math.max(level.lineY, last + 20))
    last = labelY
    return { ...level, labelY }
  })
}

export function layoutChart(chart) {
  const bounds = boundsOf(chart)
  const y = value => yOf(value, bounds)
  const zoneMid = (chart.lockedZone.low + chart.lockedZone.high) / 2
  const levels = stagger([
    { id: 'vah', price: chart.valueArea.vah, name: 'Value area high (VAH)', tone: 'value', tag: price(chart.valueArea.vah) },
    { id: 'poc', price: chart.valueArea.poc, name: 'Point of control (POC)', tone: 'value', tag: price(chart.valueArea.poc) },
    { id: 'val', price: chart.valueArea.val, name: 'Value area low (VAL)', tone: 'value', tag: price(chart.valueArea.val) },
    { id: 'zone', price: zoneMid, name: `Target zone · ${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}`, tone: 'zone', tag: '' },
    { id: 'invalid', price: chart.hardInvalidation, name: 'Invalidation', tone: 'invalid', tag: price(chart.hardInvalidation) }
  ].map(level => ({ ...level, lineY: y(level.price) })))

  const slot = (CHART.plotRight - CHART.plotLeft) / Math.max(chart.bars.length, 1)
  const body = Math.min(16, Math.max(6, slot * 0.42))
  const bars = chart.bars.map((bar, index) => {
    const x = CHART.plotLeft + slot * (index + 0.5)
    const open = y(bar.open)
    const close = y(bar.close)
    return {
      ...bar,
      x,
      highY: y(bar.high),
      lowY: y(bar.low),
      bodyY: Math.min(open, close),
      bodyH: Math.max(1.5, Math.abs(close - open)),
      body,
      up: bar.close >= bar.open
    }
  })
  const zoneTop = y(chart.lockedZone.high)
  const zoneBottom = y(chart.lockedZone.low)
  return {
    levels,
    bars,
    zone: {
      y: Math.min(zoneTop, zoneBottom),
      height: Math.max(8, Math.abs(zoneBottom - zoneTop)),
      label: `Target zone · ${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}`
    }
  }
}
