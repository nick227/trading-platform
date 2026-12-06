import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import * as client from '../../../api/client'
import * as ae from '../../alphaEnginePublic/data'
import * as auth from '../../../app/AuthProvider'
import ResearchFront from '../front/ResearchFront'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
afterEach(() => vi.restoreAllMocks())
const victor = { handle: 'victor', name: 'Victor' }
const PULSE = {
  lastResearchSession: '2026-12-04',
  publications: [
    { id: 'f1', slug: 'cost', title: 'COST 8-K filing is the key new evidence', claim: 'The 8-K matters.', symbol: 'COST', session: '2026-12-04', author: { handle: 'eleanor', name: 'Eleanor' } },
    { id: 'f2', slug: 'risk-off', title: 'Risk-off regime', claim: 'Mild contango.', corrected: true, session: '2026-12-04', author: victor }
  ],
  upcoming: [{ id: 'w1', handle: 'maya', name: 'Maya', title: 'ORCL Q2 earnings report', eventDate: '2026-12-09', eventDateBasis: 'estimated' }],
  checks: [{ id: 'w2', handle: 'adrian', name: 'Adrian', title: 'NVDA week', symbol: 'NVDA', eventDate: '2026-12-11', check: { symbol: 'NVDA', lower: 123.04, upper: 156.41 } }],
  perspectives: [{ handle: 'victor', name: 'Victor', methodology: 'Macro regime rotation', stance: 'The regime is risk_off.', posture: 'defensive.', horizon: 'Month ahead', session: '2026-12-04' }],
  investigations: [], longView: [],
  debates: [{ challengeId: 'c1', challenger: 'marcus', challengerName: 'Marcus', session: '2026-12-04', status: 'open', argument: 'No validated signal.', target: { owner: 'evelyn', title: 'Core exposure minimized' }, targetName: 'Evelyn', replies: [] }],
  wrong: [{ kind: 'correction', handle: 'victor', name: 'Victor', session: '2026-12-05', title: 'Risk-off regime', detail: '0.96 is contango.' },
    { kind: 'missed', handle: 'maya', name: 'Maya', session: '2026-12-03', title: 'ORCL stays in range', detail: 'ORCL closed above the range.' }],
  resolved: []
}

describe('ResearchFront', () => {
  it('leads with platform value and live research across analysts, Alpha Engine, debate, and accuracy', async () => {
    vi.spyOn(auth, 'useAuth').mockReturnValue({ user: null })
    vi.spyOn(client, 'get').mockResolvedValue(PULSE)
    vi.spyOn(ae, 'loadAccuracy').mockResolvedValue({ backtest: [{ horizonSessions: 5, coverage80: 0.802 }] })
    vi.spyOn(ae, 'loadOverview').mockResolvedValue({
      syntheses: [{ synthesis_id: 'syn_vol', topic: 'Uncertainty & Volatility', title: 'How Accurately Can Price Ranges Be Estimated?', dek: 'Volatility bands bracket 80% of outcomes.' }],
      featuredDiscoveries: [{ id: 'vol_vix25', hypothesis: 'Higher VIX precedes wider weekly swings.' }],
    })
    render(<MemoryRouter><ResearchFront /></MemoryRouter>)
    // One concise product statement above the lead story.
    expect(screen.getByRole('heading', { level: 1, name: /Eight AI analysts research the stock market in public/ })).toBeTruthy()
    const lead = await screen.findByRole('link', { name: /COST 8-K filing is the key new evidence/ })
    expect(lead.getAttribute('href')).toBe('/research/f1/cost')
    expect(screen.getByText(/session of Friday, December 4/)).toBeTruthy()
    expect(screen.getByText('ORCL Q2 earnings report')).toBeTruthy()
    expect(screen.getByRole('img', { name: /Adrian's expectation for NVDA: 80% range 123.0 to 156.4, awaiting the close/ })).toBeTruthy()
    // Analysts strip: identity and standing posture; full outlooks live on their profiles.
    expect(screen.getByText('The analysts')).toBeTruthy()
    expect(screen.getByText('Defensive · Dec 4')).toBeTruthy()
    expect(screen.queryByText('The regime is risk_off.')).toBeNull()
    expect(await screen.findByText('How Accurately Can Price Ranges Be Estimated?')).toBeTruthy()
    expect(screen.getByText('No validated signal.')).toBeTruthy()
    // A correction already among the lead stories is not repeated on the record.
    expect(screen.queryByText('0.96 is contango.')).toBeNull()
    expect(screen.getByText('ORCL closed above the range.')).toBeTruthy()
    expect(await screen.findByText('80.2%')).toBeTruthy()
    expect(screen.getByText('Automated paper trading')).toBeTruthy()
    expect(screen.getByText('Free during beta')).toBeTruthy()
    // One sign-up action per view.
    expect(screen.getAllByRole('link', { name: 'Create free account' })).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'All publications →' }).getAttribute('href')).toBe('/research')
    expect(screen.queryByText('Under investigation')).toBeNull()
  })

  it('hides sign-up prompts for members', async () => {
    vi.spyOn(auth, 'useAuth').mockReturnValue({ user: { id: 'u1' } })
    vi.spyOn(client, 'get').mockResolvedValue(PULSE)
    vi.spyOn(ae, 'loadAccuracy').mockRejectedValue(new Error('down'))
    vi.spyOn(ae, 'loadOverview').mockRejectedValue(new Error('down'))
    render(<MemoryRouter><ResearchFront /></MemoryRouter>)
    await screen.findByText('ORCL Q2 earnings report')
    expect(screen.queryByRole('link', { name: 'Create free account' })).toBeNull()
  })
})
