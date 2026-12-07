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
  it('draws the value area, zone, invalidation, naive gamma, and replay badge', () => {
    render(<DeskChart chart={chart} provenance={{ isReplay: true, isProxy: false }} />)
    expect(screen.getByRole('img', { name: /value area/i })).toBeInTheDocument()
    expect(screen.getByText(/21480 \/ 21420 \/ 21365/)).toBeInTheDocument()
    expect(screen.getByText(/21322–21348/)).toBeInTheDocument()
    expect(screen.getByText(/Invalidation 21295/)).toBeInTheDocument()
    expect(screen.getByText(/Gamma naive/)).toBeInTheDocument()
    expect(screen.getByText('REPLAY')).toBeInTheDocument()
    expect(screen.queryByText('PROXY')).not.toBeInTheDocument()
  })
})
