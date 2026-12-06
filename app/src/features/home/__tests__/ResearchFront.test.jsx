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
  it('leads with the newest discovery and shows the week ahead, perspectives, debate and the record', async () => {
    vi.spyOn(auth, 'useAuth').mockReturnValue({ user: null })
    vi.spyOn(client, 'get').mockResolvedValue(PULSE)
    vi.spyOn(ae, 'loadAccuracy').mockResolvedValue({ backtest: [{ horizonSessions: 5, coverage80: 0.802 }] })
    render(<MemoryRouter><ResearchFront /></MemoryRouter>)
    const lead = await screen.findByRole('link', { name: /COST 8-K filing is the key new evidence/ })
    expect(lead.getAttribute('href')).toBe('/research/f1/cost')
    expect(screen.getByText(/session of Friday, December 4/)).toBeTruthy()
    expect(screen.getByText('ORCL Q2 earnings report')).toBeTruthy()
    expect(screen.getByRole('img', { name: /Adrian's expectation for NVDA: 80% range 123.0 to 156.4, awaiting the close/ })).toBeTruthy()
    expect(screen.getByText('The regime is risk_off.')).toBeTruthy()
    expect(screen.getByText('Defensive · Month ahead · Dec 4')).toBeTruthy()
    expect(screen.getByText('No validated signal.')).toBeTruthy()
    // A correction already among the lead stories is not repeated on the record.
    expect(screen.queryByText('0.96 is contango.')).toBeNull()
    expect(screen.getByText('ORCL closed above the range.')).toBeTruthy()
    expect(await screen.findByText('80.2%')).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Create free account' })).toHaveLength(2)
    expect(screen.queryByText('Under investigation')).toBeNull()
  })

  it('hides sign-up prompts for members', async () => {
    vi.spyOn(auth, 'useAuth').mockReturnValue({ user: { id: 'u1' } })
    vi.spyOn(client, 'get').mockResolvedValue(PULSE)
    vi.spyOn(ae, 'loadAccuracy').mockRejectedValue(new Error('down'))
    render(<MemoryRouter><ResearchFront /></MemoryRouter>)
    await screen.findByText('ORCL Q2 earnings report')
    expect(screen.queryByRole('link', { name: 'Create free account' })).toBeNull()
  })
})
