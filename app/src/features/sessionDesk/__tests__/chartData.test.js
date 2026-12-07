import { describe, expect, it } from 'vitest'
import { CHART_WHY, overlayLegend, planOverlayLines, toChartSeries, visiblePriceRange } from '../chartData.js'

const chart = {
  bars: [
    { timestamp: '2026-01-08T15:00:00.000Z', open: 20100, high: 20118, low: 20092, close: 20114, volume: 22000 },
    { timestamp: '2026-01-08T15:05:00.000Z', open: 20114, high: 20122, low: 20088, close: 20090, volume: 21000 }
  ],
  valueArea: { vah: 20120, poc: 20100, val: 20080 },
  lockedZone: { low: 20090, high: 20110 },
  hardInvalidation: 20070
}

describe('chartData', () => {
  it('maps session bars to candle and volume series aligned to plan prices', () => {
    const { candles, volumes } = toChartSeries(chart)
    expect(candles).toHaveLength(2)
    expect(candles[0]).toMatchObject({ open: 20100, high: 20118, low: 20092, close: 20114 })
    expect(volumes[1].value).toBe(21000)
    expect(candles.every((row) => Number.isFinite(row.time))).toBe(true)
  })

  it('builds price-pinned overlay lines for entry, mid, and stop', () => {
    expect(planOverlayLines(chart).map((line) => [line.id, line.price])).toEqual([
      ['zone-high', 20110],
      ['zone-low', 20090],
      ['mid', 20100],
      ['stop', 20070]
    ])
  })

  it('labels the overlay legend and why copy', () => {
    expect(overlayLegend(chart).map((item) => item.label)).toEqual([
      'Entry 20,090–20,110',
      'Mid 20,100',
      'Stop 20,070'
    ])
    expect(CHART_WHY).toMatch(/Morning Plan/)
  })

  it('widens the visible range to include the stop when overlay is on', () => {
    const withOverlay = visiblePriceRange(chart, true)
    const bare = visiblePriceRange(chart, false)
    expect(withOverlay.minValue).toBeLessThan(20070)
    expect(bare.minValue).toBeGreaterThan(withOverlay.minValue)
  })
})
