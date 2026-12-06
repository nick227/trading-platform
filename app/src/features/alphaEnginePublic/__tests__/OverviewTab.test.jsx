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
      syntheses: [
        {
          synthesis_id: 'syn_volatility_and_range_calibration',
          title: 'How Accurately Can Daily and Weekly Price Ranges Be Estimated?',
          dek: 'Volatility-scaled bands bracket 80% of outcomes reliably across daily and weekly windows.',
          topic: 'Uncertainty & Volatility',
          evidence_summary: { supporting_count: 5, negative_count: 2 },
        },
        {
          synthesis_id: 'syn_directional_signals_fail_oos',
          title: 'Why Most Short-Term Directional Stock Signals Fail Out of Sample',
          dek: 'Zero of 16 classic directional signals survived strict survivorship-free testing.',
          topic: 'Directional Signals',
          evidence_summary: { supporting_count: 0, negative_count: 6 },
        },
      ],
      contradictions: [
        {
          contradiction_id: 'contra_knn_conformal_macro_vs_stock',
          title: 'Nearest-neighbor conformal ranges help macro indexes but underperform on stocks',
          plain_explanation: 'Method gains 3.2% on 18-year macro panels yet degrades single-stock intervals by 2.2%.',
          status: 'regime_explained',
        },
      ],
      featuredDiscoveries: [
        { id: 'vol_vix25', hypothesis: 'Higher VIX regimes precede wider 5-session moves.', verdict: 'supported', t_nw: 7.63, p_holm: 0.0001, independent_episodes: 180, category: 'volatility_structure', dataset: 'sandbox_v1' },
      ],
      knowledgeSummary: { total_findings: 158, directional_hypotheses_tested: 16, directional_hypotheses_supported: 0, discoveries_not_supported: 24, closed_paths_count: 2 },
      graphSummary: { total_nodes: 176, total_edges: 259 },
      openQuestions: [{ id: 'open_question:pit_horizon_252s_sample', label: 'Accumulate additional pre-holdout years for annual single-stock checks' }],
      baseRates: { cells: 404, cells_differ_from_normal: 0, cells_std_spread_differs: 41 },
      calibratedRanges: { out_of_universe_simulation: { '5 sessions': { coverage80: 0.791, n: 73914 } } },
      fundamentalsSummary: { companies_covered: 75, total_filings_stored: 1478 },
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

  it('renders plain-English syntheses, contradictions, discoveries, and zero banned words', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine']}>
        <Routes>
          <Route path="/alpha-engine" element={<OverviewTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('How Accurately Can Daily and Weekly Price Ranges Be Estimated?')).toBeInTheDocument()
    expect(screen.getByText('Research syntheses')).toBeInTheDocument()
    expect(screen.getByText('Why Most Short-Term Directional Stock Signals Fail Out of Sample')).toBeInTheDocument()
    expect(screen.getByText('Where our evidence disagrees')).toBeInTheDocument()
    expect(screen.getByText('Key empirical findings')).toBeInTheDocument()
    expect(screen.getByText('Higher VIX regimes precede wider 5-session moves.')).toBeInTheDocument()
    expect(screen.getByText(/75 companies covered/)).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})
