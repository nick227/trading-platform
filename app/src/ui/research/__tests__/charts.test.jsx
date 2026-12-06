import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { EvidenceChart, PriceSince, hasEvidenceChart } from '../charts'
import series from './chartSeries.fixture.json'

// Chart series built by the server's evidence builders from real Alpha Engine responses (2026-12-04).
const chart = type => series.find(s => s.chart.type === type).chart
const closes = Array.from({ length: 30 }, (_, i) => ({ session: `2026-11-${String(i + 1).padStart(2, '0')}`, close: 100 + i }))

describe('research charts', () => {
  it('draws the price around a publication, the cited range ahead of it, and the change since', () => {
    const data = { symbol: 'NVDA', published: '2026-11-20', closes, since: { session: '2026-11-20', close: 119, last: closes.at(-1), change: 129 / 119 - 1, sessions: 10 } }
    const range = { type: 'range', symbol: 'NVDA', horizons: { 21: { lower80: 106.83, upper80: 179.31 } } }
    render(<PriceSince data={data} range={range} authorName="Adrian" />)
    expect(screen.getByText('NVDA since publication')).toBeTruthy()
    expect(screen.getByText('+8.4% over 10 sessions since publication on Nov 20')).toBeTruthy()
    expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/Published at \$119\.00 on Nov 20, 2026; \$129\.00 now, \+8\.4% since\. Adrian cited an 80% range of \$106\.83 to \$179\.31 for the next 21 sessions\./)
    expect(screen.getByText('Cited 80% range')).toBeTruthy()
    fireEvent.click(screen.getByText('Show the numbers'))
    expect(screen.getByRole('cell', { name: '$129.00' })).toBeTruthy()
  })

  it('says when a finding was published at the latest close, and draws nothing without enough history', () => {
    const { container, rerender } = render(<PriceSince data={{ symbol: 'NVDA', published: '2026-11-30', closes, since: { session: '2026-11-30', close: 129, last: closes.at(-1), change: 0, sessions: 0 } }} />)
    expect(screen.getByText('Published at the latest close, $129.00; the three months before it')).toBeTruthy()
    rerender(<PriceSince data={{ symbol: 'NVDA', published: '2026-11-30', closes: closes.slice(0, 3) }} />)
    expect(container.innerHTML).toBe('')
  })

  it('draws each cited Alpha Engine series with a summary and its numbers', () => {
    for (const type of ['fundamentals', 'analogs', 'horizons', 'regimes']) expect(hasEvidenceChart(chart(type))).toBe(true)
    expect(hasEvidenceChart({ type: 'range' })).toBe(false)
    const { unmount } = render(<EvidenceChart chart={chart('analogs')} />)
    expect(screen.getByText('What followed similar past states: NVDA')).toBeTruthy()
    expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/^15 historical analogs for NVDA\. Median return afterwards \+13\.7%, positive 67% of the time, against \+3\.0% across all periods\.$/)
    unmount()
    render(<EvidenceChart chart={chart('horizons')} />)
    expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/^Next session: median \+0\.1%.*Next quarter: median \+4\.5%, 80% between -8\.0% and \+13\.5%$/)
  })

  it('reads regime and fundamentals labels in sentence case', () => {
    render(<><EvidenceChart chart={chart('regimes')} /><EvidenceChart chart={chart('fundamentals')} /></>)
    expect(screen.getAllByText('Pause or neutral').length).toBeGreaterThan(0)
    expect(screen.getByText('ORCL operating margin')).toBeTruthy()
  })
})
