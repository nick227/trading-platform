import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import DeskChart from '../DeskChart'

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
  it('renders session candles with the plan overlay on by default', () => {
    render(<DeskChart chart={chart} />)
    expect(screen.getByRole('img', { name: /session candlesticks/i })).toBeInTheDocument()
    expect(screen.getByLabelText('Overlay key')).toBeInTheDocument()
    expect(screen.getByText('Entry 20,090–20,110')).toBeInTheDocument()
    expect(screen.getByText('Mid 20,100')).toBeInTheDocument()
    expect(screen.getByText('Stop 20,070')).toBeInTheDocument()
    expect(screen.getByLabelText('Stop 20,070')).toHaveTextContent(/STOP/)
    expect(screen.queryByText(/TradingView|PLAN PROPOSALS|US 100 Cash CFD/i)).not.toBeInTheDocument()
  })

  it('hides overlay graphics when the plan overlay toggle is turned off', () => {
    render(<DeskChart chart={chart} />)
    fireEvent.click(screen.getByRole('checkbox', { name: /plan overlay/i }))
    expect(screen.getByText('Raw session candles')).toBeInTheDocument()
    expect(screen.queryByText('Entry 20,090–20,110')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Stop 20,070')).not.toBeInTheDocument()
  })
})
