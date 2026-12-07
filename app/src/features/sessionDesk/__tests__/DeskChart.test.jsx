import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import DeskChart from '../DeskChart'
import { placePills } from '../chartGeometry'

const chart = {
  bars: [
    { index: 0, timestamp: '2026-01-06T15:00:00.000Z', open: 21340, high: 21350, low: 21330, close: 21345, volume: 21000, isBarUnderReview: false },
    { index: 1, timestamp: '2026-01-06T15:05:00.000Z', open: 21345, high: 21355, low: 21335, close: 21350, volume: 22000, isBarUnderReview: false },
    { index: 2, timestamp: '2026-01-06T15:10:00.000Z', open: 21355, high: 21362, low: 21322, close: 21348, volume: 31000, isBarUnderReview: true }
  ],
  valueArea: { vah: 21480, poc: 21420, val: 21365 },
  lockedZone: { low: 21322, high: 21348 },
  hardInvalidation: 21295,
  gammaLevels: { gammaFlip: 21310, callWall: 21550, putWall: 21250, badge: 'naive' }
}

describe('desk candlestick', () => {
  it('explains the chart with a legend, axis ticks, tagged pills, and a latest-bar label', () => {
    render(<DeskChart chart={chart} />)
    expect(screen.getByRole('img', { name: /entry zone, yesterday’s range, and stop/i })).toBeInTheDocument()
    expect(screen.getByText('Entry zone (21,322–21,348)')).toBeInTheDocument()
    expect(screen.getByText('Stop if wrong (21,295)')).toBeInTheDocument()
    expect(screen.getByText('Yesterday’s middle (21,420)')).toBeInTheDocument()
    expect(screen.getByText('Yesterday’s range (21,365–21,480)')).toBeInTheDocument()
    expect(screen.getByText('Latest Bar')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Bar 1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Bar 2' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Latest' })).toBeInTheDocument()
    expect(screen.getByText(/Open 21,355 · High 21,362 · Low 21,322 · Close 21,348 · Volume 31,000/)).toBeInTheDocument()
    expect(screen.getByLabelText('Yesterday high 21,480')).toHaveTextContent(/HIGH/)
    expect(screen.getByLabelText('Stop if wrong 21,295')).toHaveTextContent(/STOP/)
    expect(screen.queryByText(/Replay/)).not.toBeInTheDocument()
    expect(screen.queryByText(/\bVAH\b|\bPOC\b|\bVAL\b/)).not.toBeInTheDocument()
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
