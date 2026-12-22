import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ContextStrip } from '../LiveView.jsx'
import { capabilityLine } from '../watchlistCopy.js'

describe('L7 expanded tickers in Live and Settings copy', () => {
  const day = { session: '2026-12-21', today: '2026-12-21', events: [], risk: {}, earnings: { items: [{ symbol: 'SPY', date: '2027-01-30' }] },
    feed: { symbols: [{ symbol: 'SPY', earningsChecked: true }, { symbol: 'COIN', earningsChecked: false }] } }

  it('says earnings weren’t checked for a stock outside the core 10, instead of “couldn’t check”', () => {
    render(<ContextStrip day={day} ticker="COIN" levels={null} />)
    expect(screen.getByText('Not checked')).toBeInTheDocument()
  })

  it('words Past Days honestly at each stage', () => {
    const base = { tier: 'expanded', liveFeedSlot: 'streaming', radar: false, pastDaysProgressPct: 100 }
    expect(capabilityLine({ ...base, backfill: 'ready', pastDaysStatus: 'unavailable', pastDaysSessions: 45 })).toContain('Past-day lookup unavailable — only 45 sessions stored so far')
    expect(capabilityLine({ ...base, backfill: 'ready', pastDaysStatus: 'partial', pastDaysSessions: 140 })).toContain('Past days: 140 sessions stored (partial year)')
    expect(capabilityLine({ ...base, backfill: 'ready', pastDaysStatus: 'full', pastDaysSessions: 252 })).toContain('Full year of past days · Live prices')
    expect(capabilityLine({ ...base, backfill: 'failed', pastDaysStatus: 'unavailable', pastDaysSessions: 0 })).toContain('History couldn’t load — save again to retry')
    expect(capabilityLine({ ...base, backfill: 'ready', pastDaysStatus: 'full', liveFeedSlot: 'none', radar: true })).toContain('Radar · priced when open in Live')
  })
})
