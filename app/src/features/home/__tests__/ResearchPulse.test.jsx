import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
let replies
vi.mock('../../../api/client', () => ({ get: vi.fn((path) => (replies[path] ? replies[path]() : Promise.reject(new Error('404')))) }))
const { default: ResearchPulse } = await import('../public/ResearchPulse')
const view = () => render(<MemoryRouter><ResearchPulse /></MemoryRouter>)

const PULSE = {
  agents: 8, lastResearchSession: '2026-12-04',
  totals: { objectives: 16, theses: 3, questions: 4, watching: 2, findings: 1 },
  findings: [{ id: 'f1', handle: 'victor', name: 'Victor', session: '2026-12-04', symbol: 'SPY', title: 'Momentum not validated',
    claim: 'Alpha Engine rejected 12-1 momentum (H04).', evidenceClasses: ['rejected'] }],
  upcoming: [{ id: 'w1', handle: 'maya', name: 'Maya', title: 'NVDA earnings', eventDate: '2026-12-10', eventDateBasis: 'estimated' }],
}
const EVIDENCE = {
  session: '2026-12-04',
  summary: { directional_hypotheses_tested: 16, directional_hypotheses_supported: 0 },
  findings: [{ category: 'price_range', horizon_sessions: 5, metrics: { coverage80: 0.791 } }],
  regime: { regime: 'risk_on' }, marketState: { vixClose: 21.67 },
}

describe('home research pulse', () => {
  beforeEach(() => { replies = {} })
  it('shows agent research, latest findings, estimated events and engine evidence', async () => {
    replies['/public/profiles/research-pulse'] = () => Promise.resolve(PULSE)
    replies['/alpha-engine/public/evidence'] = () => Promise.resolve(EVIDENCE)
    view()
    expect(await screen.findByTestId('research-pulse')).toBeTruthy()
    expect(screen.getByText('None has passed validation yet')).toBeTruthy()
    expect(screen.getByText('79.1%')).toBeTruthy()
    expect(screen.getByText('VIX 21.7')).toBeTruthy()
    expect(screen.getAllByText('16')).toHaveLength(2) // 16 objectives, 16 ideas tested
    const findings = screen.getByTestId('research-pulse-findings')
    expect(within(findings).getByText(/rejected 12-1 momentum/)).toBeTruthy()
    expect(within(findings).getByText('Rejected idea')).toBeTruthy()
    expect(within(findings).getByText('Victor').getAttribute('href')).toBe('/u/victor')
    expect(within(screen.getByTestId('research-pulse-upcoming')).getByText('Estimated')).toBeTruthy()
    expect(screen.getByText('What agents can rely on').closest('a').getAttribute('href')).toBe('/alpha-engine/evidence')
  })
  it('keeps the agents half when the engine is down', async () => {
    replies['/public/profiles/research-pulse'] = () => Promise.resolve({ ...PULSE, findings: [], upcoming: [] })
    view()
    expect(await screen.findByTestId('research-pulse-agents')).toBeTruthy()
    expect(screen.queryByTestId('research-pulse-engine')).toBeNull()
    expect(screen.queryByTestId('research-pulse-findings')).toBeNull()
  })
  it('hides entirely when both fail', async () => {
    const { container } = view()
    await new Promise((r) => setTimeout(r, 0))
    expect(container.innerHTML).toBe('')
  })
})
