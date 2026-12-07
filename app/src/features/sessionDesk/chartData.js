import { price } from './copy.js'

/** Convert session desk bars into lightweight-charts candle + volume rows. */
export function toChartSeries(chart) {
  const candles = []
  const volumes = []
  for (const bar of chart.bars ?? []) {
    const time = Math.floor(Date.parse(bar.timestamp) / 1000)
    if (!Number.isFinite(time)) continue
    candles.push({
      time,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close
    })
    volumes.push({
      time,
      value: bar.volume ?? 0,
      color: bar.close >= bar.open ? 'rgba(16, 185, 129, 0.45)' : 'rgba(100, 116, 139, 0.45)'
    })
  }
  return { candles, volumes }
}

/** Price lines pinned to the Morning Plan levels. */
export function planOverlayLines(chart) {
  return [
    {
      id: 'zone-high',
      price: chart.lockedZone.high,
      color: '#12804a',
      lineWidth: 1,
      lineStyle: 2,
      title: 'Entry high',
      axisLabelVisible: true
    },
    {
      id: 'zone-low',
      price: chart.lockedZone.low,
      color: '#12804a',
      lineWidth: 1,
      lineStyle: 2,
      title: 'Entry low',
      axisLabelVisible: true
    },
    {
      id: 'mid',
      price: chart.valueArea.poc,
      color: '#d97706',
      lineWidth: 1,
      lineStyle: 1,
      title: 'Mid',
      axisLabelVisible: true
    },
    {
      id: 'stop',
      price: chart.hardInvalidation,
      color: '#ef4444',
      lineWidth: 2,
      lineStyle: 0,
      title: 'Stop',
      axisLabelVisible: true
    }
  ]
}

export function overlayLegend(chart) {
  return [
    { tone: 'zone', label: `Entry ${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}` },
    { tone: 'poc', label: `Mid ${price(chart.valueArea.poc)}` },
    { tone: 'invalid', label: `Stop ${price(chart.hardInvalidation)}` }
  ]
}

export const CHART_WHY = 'Confirming session structure against the Morning Plan levels.'

/** Expand the visible price range so overlay levels stay on-screen. */
export function visiblePriceRange(chart, includeOverlay) {
  let min = Infinity
  let max = -Infinity
  for (const bar of chart.bars ?? []) {
    min = Math.min(min, bar.low)
    max = Math.max(max, bar.high)
  }
  if (includeOverlay) {
    min = Math.min(min, chart.lockedZone.low, chart.hardInvalidation, chart.valueArea.poc)
    max = Math.max(max, chart.lockedZone.high, chart.valueArea.poc)
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { minValue: 0, maxValue: 1 }
  }
  const pad = (max - min) * 0.08 || 1
  return { minValue: min - pad, maxValue: max + pad }
}
