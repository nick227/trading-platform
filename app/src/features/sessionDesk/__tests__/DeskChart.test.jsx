import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import DeskChart from '../DeskChart'

const chart = {
  bars: [{ index: 0, timestamp: '2026-01-06T15:10:00.000Z', open: 21355, high: 21362, low: 21322, close: 21348, volume: 31000, isBarUnderReview: true }],
  valueArea: { vah: 21480, poc: 21420, val: 21365 },
  lockedZone: { low: 21322, high: 21348 },
  hardInvalidation: 21295,
  gammaLevels: { gammaFlip: 21310, callWall: 21550, putWall: 21250, badge: 'naive' }
}

describe('desk candlestick', () => {
  it('names the zone, value area, invalidation, and naive gamma levels', () => {
    render(<DeskChart chart={chart} gate={{ barTimestamp: chart.bars[0].timestamp, regime: true, location: true, participation: true, flow: true }} />)
    expect(screen.getByRole('img', { name: /target zone, value area, and invalidation/i })).toBeInTheDocument()
    expect(screen.getByText('Target zone · 21,322–21,348')).toBeInTheDocument()
    expect(screen.getByText('Value area high (VAH)')).toBeInTheDocument()
    expect(screen.getByText('Point of control (POC)')).toBeInTheDocument()
    expect(screen.getByText('Value area low (VAL)')).toBeInTheDocument()
    expect(screen.getByText('Invalidation')).toBeInTheDocument()
    expect(screen.getByText('Gamma flip (naive)')).toBeInTheDocument()
    expect(screen.getByText('Call wall (naive)')).toBeInTheDocument()
    expect(screen.getByText('Put wall (naive)')).toBeInTheDocument()
    expect(screen.getByText('21,295')).toBeInTheDocument()
    expect(screen.getByText(/Bar under review/)).toBeInTheDocument()
  })
})
