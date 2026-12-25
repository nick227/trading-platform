import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ContextStrip } from '../LiveView.jsx'
import { capabilityLine } from '../watchlistCopy.js'

describe('L7 expanded tickers in Live and Settings copy', () => {
  const day = { session: '2026-12-21', today: '2026-12-21', events: [], risk: {}, earnings: { items: [{ symbol: 'SPY', date: '2027-01-30' }] },
    feed: { symbols: [{ symbol: 'SPY', earningsChecked: true }, { symbol: 'COIN', earningsChecked: false }] } }

  it('leaves earnings out for a stock outside the core 10 instead of an empty or misleading value', () => {
    render(<ContextStrip day={day} ticker="COIN" levels={null} />)
    expect(screen.queryByText('Earnings')).toBeNull()
    expect(screen.queryByText(/Couldn’t check|—/)).toBeNull()
  })

  it('words an added stock plainly at each stage', () => {
    const base = { tier: 'expanded', liveFeedSlot: 'streaming', radar: false, pastDaysProgressPct: 40 }
    expect(capabilityLine({ tier: 'core' })).toBe('Suggested trades every morning')
    expect(capabilityLine({ ...base, backfill: 'warming' })).toBe('Loading price history… 40%')
    expect(capabilityLine({ ...base, backfill: 'ready' })).toBe('Your own trades · chart in Live')
    expect(capabilityLine({ ...base, backfill: 'failed' })).toMatch(/didn’t load/)
    expect(capabilityLine(null)).toBe('Checking…')
  })
})
