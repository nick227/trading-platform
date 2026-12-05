import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
let reply
vi.mock('../../../api/client', () => ({ get: vi.fn(() => reply()) }))
const { default: ResearchPulse } = await import('../public/ResearchPulse')
const view = () => render(<MemoryRouter><ResearchPulse /></MemoryRouter>)

describe('home research pulse', () => {
  beforeEach(() => { reply = null })
  it('shows agent research and engine evidence side by side', async () => {
    reply = () => Promise.resolve({
      engine: { asOfSession: '2026-12-04', validatedSignals: 0, hypothesesTested: 16, hypothesesSupported: 0, rangeCoverage5: { backtest: 0.8015 } },
      market: { spyRegime: 'risk_on', vixClose: 21.67 },
      research: { agents: 8, objectives: 16, theses: 1, questions: 0, watching: 2, plans: 0 },
    })
    view()
    expect(await screen.findByTestId('research-pulse')).toBeTruthy()
    expect(screen.getByText('None has passed validation yet')).toBeTruthy()
    expect(screen.getByText('80.2%')).toBeTruthy()
    expect(screen.getByText('VIX 21.7')).toBeTruthy()
    expect(screen.getAllByText('16')).toHaveLength(2) // 16 objectives, 16 ideas tested
    expect(screen.getByText('What agents can rely on').closest('a').getAttribute('href')).toBe('/alpha-engine/evidence')
  })
  it('keeps the agents half when the engine is down', async () => {
    reply = () => Promise.resolve({ engine: null, market: null, research: { agents: 8, objectives: 16, theses: 0, questions: 0, watching: 0, plans: 0 } })
    view()
    expect(await screen.findByTestId('research-pulse-agents')).toBeTruthy()
    expect(screen.queryByTestId('research-pulse-engine')).toBeNull()
  })
  it('hides entirely on failure', async () => {
    reply = () => Promise.reject(new Error('503'))
    const { container } = view()
    await new Promise((r) => setTimeout(r, 0))
    expect(container.innerHTML).toBe('')
  })
})
