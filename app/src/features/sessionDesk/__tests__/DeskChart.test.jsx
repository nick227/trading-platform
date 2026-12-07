import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import DeskChart from '../DeskChart'
import { placePills } from '../chartGeometry'

const chart = {
  bars: [{ index: 0, timestamp: '2026-01-06T15:10:00.000Z', open: 21355, high: 21362, low: 21322, close: 21348, volume: 31000, isBarUnderReview: true }],
  valueArea: { vah: 21480, poc: 21420, val: 21365 },
  lockedZone: { low: 21322, high: 21348 },
  hardInvalidation: 21295,
  gammaLevels: { gammaFlip: 21310, callWall: 21550, putWall: 21250, badge: 'naive' }
}

describe('desk candlestick', () => {
  it('pins value, zone, and invalidation prices to the right edge and leaves gamma off the figure', () => {
    render(
      <DeskChart
        chart={chart}
        provenance={{ isReplay: true, isProxy: true }}
        strategy={{ name: 'Failed Breakout Reversal', rule: 'Waiting for a flush into 21,322–21,348 that reclaims higher · Stop below 21,295' }}
      />
    )
    expect(screen.getByRole('img', { name: /target zone, value area, and invalidation/i })).toBeInTheDocument()
    expect(screen.getByText('Failed Breakout Reversal')).toBeInTheDocument()
    expect(screen.getByText(/Stop below 21,295/)).toBeInTheDocument()
    expect(screen.queryByText(/Liquidity-Sweep Fade ·/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Value area high 21,480')).toBeInTheDocument()
    expect(screen.getByLabelText('Point of control 21,420')).toBeInTheDocument()
    expect(screen.getByLabelText('Value area low 21,365')).toBeInTheDocument()
    expect(screen.getByLabelText('Zone high 21,348')).toBeInTheDocument()
    expect(screen.getByLabelText('Zone low 21,322')).toBeInTheDocument()
    expect(screen.getByLabelText('Invalidation 21,295')).toBeInTheDocument()
    expect(screen.queryByText(/Gamma flip/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Call wall/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Put wall/)).not.toBeInTheDocument()
    expect(screen.getByText(/Replay · Proxy · 5m Bars Under Review/)).toBeInTheDocument()
  })

  it('separates price pills that would land on the same row', () => {
    const placed = placePills([
      { id: 'a', lineY: 40 },
      { id: 'b', lineY: 48 },
      { id: 'c', lineY: 90 }
    ])
    expect(placed.map(level => level.labelY)).toEqual([40, 60, 90])
    expect(placed[1].nudged).toBe(true)
    expect(placed[2].nudged).toBe(false)
  })
})
