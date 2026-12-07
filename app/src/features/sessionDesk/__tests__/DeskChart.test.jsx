import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import DeskChart from '../DeskChart'

const priceLines = []
const candlesSeries = {
  setData: vi.fn(),
  applyOptions: vi.fn(),
  createPriceLine: vi.fn((opts) => {
    const line = { opts }
    priceLines.push(line)
    return line
  }),
  removePriceLine: vi.fn((line) => {
    const index = priceLines.indexOf(line)
    if (index >= 0) priceLines.splice(index, 1)
  }),
  priceToCoordinate: vi.fn((price) => 200 - (price - 20070) * 0.4)
}

vi.mock('lightweight-charts', () => {
  const LineStyle = { Solid: 0, Dotted: 1, Dashed: 2, LargeDashed: 3 }
  const createChart = vi.fn(() => ({
    addSeries: vi.fn((_type, opts) => {
      if (opts?.priceScaleId === 'volume') {
        return { setData: vi.fn() }
      }
      return candlesSeries
    }),
    priceScale: vi.fn(() => ({ applyOptions: vi.fn() })),
    timeScale: vi.fn(() => ({
      fitContent: vi.fn(),
      subscribeVisibleLogicalRangeChange: vi.fn()
    })),
    remove: vi.fn()
  }))
  return {
    createChart,
    CandlestickSeries: 'CandlestickSeries',
    HistogramSeries: 'HistogramSeries',
    ColorType: { Solid: 'solid' },
    CrosshairMode: { Normal: 0 },
    LineStyle
  }
})

const chart = {
  bars: [
    { index: 0, timestamp: '2026-01-08T15:00:00.000Z', open: 20100, high: 20118, low: 20092, close: 20114, volume: 22000, isBarUnderReview: false },
    { index: 1, timestamp: '2026-01-08T15:05:00.000Z', open: 20114, high: 20122, low: 20088, close: 20116, volume: 21000, isBarUnderReview: false },
    { index: 2, timestamp: '2026-01-08T15:10:00.000Z', open: 20096, high: 20105, low: 20084, close: 20090, volume: 24000, isBarUnderReview: true }
  ],
  valueArea: { vah: 20120, poc: 20100, val: 20080 },
  lockedZone: { low: 20090, high: 20110 },
  hardInvalidation: 20070
}

describe('session desk chart', () => {
  beforeEach(() => {
    priceLines.length = 0
    candlesSeries.createPriceLine.mockClear()
    candlesSeries.removePriceLine.mockClear()
  })

  it('renders the market chart with plan overlay on by default', () => {
    render(<DeskChart chart={chart} asset="MNQ" sessionDate="2026-01-08" />)
    expect(screen.getByLabelText(/MNQ .* session market chart/i)).toBeInTheDocument()
    expect(screen.getByText(/2026-01-08 · session bars/)).toBeInTheDocument()
    expect(screen.getByText(/Confirming session structure against the Morning Plan/i)).toBeInTheDocument()
    expect(screen.getByText('Entry 20,090–20,110')).toBeInTheDocument()
    expect(screen.getByText('Mid 20,100')).toBeInTheDocument()
    expect(screen.getByText('Stop 20,070')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /plan overlay: on/i })).toHaveAttribute('aria-pressed', 'true')
    expect(candlesSeries.createPriceLine).toHaveBeenCalled()
    expect(screen.queryByText(/TradingView|PLAN PROPOSALS|US 100 Cash CFD/i)).not.toBeInTheDocument()
  })

  it('clears price-pinned overlay when the toggle turns off', () => {
    render(<DeskChart chart={chart} asset="MNQ" sessionDate="2026-01-08" />)
    fireEvent.click(screen.getByRole('button', { name: /plan overlay: on/i }))
    expect(screen.getByRole('button', { name: /plan overlay: off/i })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByText('Entry 20,090–20,110')).not.toBeInTheDocument()
    expect(screen.queryByText(/Confirming session structure/i)).not.toBeInTheDocument()
    expect(candlesSeries.removePriceLine).toHaveBeenCalled()
  })
})
