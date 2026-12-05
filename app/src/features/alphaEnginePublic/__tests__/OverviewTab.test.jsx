import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const getMock = vi.fn(async (path) => {
  if (path === '/alpha-engine/public/overview') {
    return {
      contract: 'tradeloom-public-overview/v1',
      session: '2026-12-05',
      partialFailures: [],
      discoveriesSummary: { total_hypotheses_tested: 42, by_verdict: { supported: 11, tentative: 7, not_supported: 24 } },
      featuredDiscoveries: [
        { id: 'vol_vix25', hypothesis: 'Higher VIX regimes precede wider 5-session moves.', verdict: 'supported', t_nw: 7.63, p_holm: 0.0001, independent_episodes: 180, category: 'volatility_structure', dataset: 'sandbox_v1' },
      ],
      knowledgeSummary: { total_findings: 145, directional_hypotheses_tested: 16, directional_hypotheses_supported: 0, discoveries_not_supported: 24, closed_paths_count: 2 },
      graphSummary: { total_nodes: 152, total_edges: 171 },
      openQuestions: [{ id: 'open_question:pit_horizon_63s_sample', label: 'Accumulate more pre-holdout quarters for 63s stock inference' }],
      commissioned: {
        count: 1,
        requests: [{ request_id: 'req_ov_1', requested_by_agent: 'julian', status: 'queued', hypothesis: 'Test volume trend dispersion in pit_v4' }],
      },
      baseRates: { cells: 404, cells_differ_from_normal: 0, cells_std_spread_differs: 41 },
      calibratedRanges: { out_of_universe_simulation: { '5 sessions': { coverage80: 0.791, n: 73914 } } },
      fundamentalsSummary: { companies_covered: 20, total_filings_stored: 232 },
      macroSeriesCount: 12,
      macroContrastsSupported: 3,
      governance: { holdout_used: false, agent_holdout_access: 'forbidden', pit_lock_from: '2026-05-28', sandbox_holdout_start: '2023-12-01' },
      limitations: ['Pre-holdout empirical science only.'],
    }
  }
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: OverviewTab } = await import('../OverviewTab')

describe('OverviewTab', () => {
  beforeEach(() => getMock.mockClear())

  it('renders scientific discoveries, ongoing investigations, and established baselines without banned words', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine']}>
        <Routes>
          <Route path="/alpha-engine" element={<OverviewTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('11 / 42')).toBeInTheDocument()
    expect(screen.getByText('Scientific discoveries')).toBeInTheDocument()
    expect(screen.getByText('Higher VIX regimes precede wider 5-session moves.')).toBeInTheDocument()
    expect(screen.getByText('Ongoing investigations')).toBeInTheDocument()
    expect(screen.getByText(/Test volume trend dispersion in pit_v4/)).toBeInTheDocument()
    expect(screen.getByText('Established baselines & uncertainty')).toBeInTheDocument()
    expect(screen.getByText('79.1%')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})
