import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { setDisplayZone } from '../../../../server/src/v2/displayTime.js'
import { LockRiskEventsFeed } from './LockRiskEventsFeed.jsx'

afterEach(cleanup)

describe('LockRiskEventsFeed', () => {
  it('renders the empty state', () => {
    render(<LockRiskEventsFeed events={[]} />)
    expect(screen.getByRole('region', { name: 'Lock and risk events today' })).toHaveTextContent('No lock or risk events today.')
  })

  it('renders lock-change, mental-stop and unplanned events in order', () => {
    setDisplayZone('America/Chicago')
    render(<LockRiskEventsFeed events={[
      { kind: 'lock', at: '2026-12-22T20:50:00.000Z', locked: true, lockReason: 'daily_loss' },
      { kind: 'unplanned_broker', at: '2026-12-22T21:05:00.000Z', symbol: 'AMD' },
      { kind: 'mental_stop', at: '2026-12-22T21:20:00.000Z', symbol: 'TSLA' },
    ]} />)
    const items = screen.getByRole('region', { name: 'Lock and risk events today' }).querySelectorAll('li')
    expect([...items].map((li) => li.textContent)).toEqual([
      '2:50 PM CT Desk locked · daily loss',
      '3:05 PM CT Unplanned broker fill · AMD',
      '3:20 PM CT Mental stop noted · TSLA',
    ])
  })
})
