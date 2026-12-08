import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const SUMMARY = {
  headline: { status: 'no_verified_result', items: [], rule: 'forward evidence only: n >= 30' },
  research_lab: { registered: '2026-11-29', hypotheses: [{ id: 'H01', name: 'short-term reversal (5d)', horizon_sessions: 5, p_holm: 1, supported: false }] },
  research_publication: { strategy: 'trend_momentum_v1', verdict: 'no_proven_edge', holdout_hit_rate: 0.479, baseline_always_up: 0.494, holdout_signals: 595 },
  strongest_experimental: [{ label: 'discovery:balance_sheet_survivor 1s', n: 50, hit_rate: 0.68, baseline_always_up: 0.43, edge_vs_baseline: 0.25, evidence: 'forward', validation: 'insufficient_independent_periods (1 < 15)' }],
  unavailable: [{ metric: 'verified_headline', reason: 'no forward result or publication has passed validation yet' }],
}
let fail = false
vi.mock('../../../api/client', () => ({ get: vi.fn(() => (fail ? Promise.reject(new Error('503')) : Promise.resolve(SUMMARY))) }))
const { default: ForwardPicks } = await import('../ForwardPicks')

describe('Admin Alpha Engine: forward picks', () => {
  it('shows the feed against its baseline, closest-to-proven with reasons, and what is not measured', async () => {
    fail = false
    render(<ForwardPicks />)
    expect(await screen.findByText('The research feed')).toBeInTheDocument()
    expect(screen.getByText('No edge', { selector: 'dd' })).toBeInTheDocument()
    expect(screen.getByText(/Needs 15 test periods, has 1/)).toBeInTheDocument()
    expect(screen.getByText("Nothing has passed the engine's checks yet.")).toBeInTheDocument()
    expect(screen.queryByText('Ideas tested')).toBeNull()
  })

  it('renders nothing when the engine is down', async () => {
    fail = true
    const { container } = render(<ForwardPicks />)
    await new Promise((r) => setTimeout(r, 0))
    expect(container.textContent).toBe('')
  })
})
