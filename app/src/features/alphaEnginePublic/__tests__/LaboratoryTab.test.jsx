import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../app/AuthProvider', () => ({ useAuth: () => ({ user: null }) }))

const LAB_PAYLOAD = {
  contract: 'tradeloom-public-laboratory/v1',
  partialFailures: [],
  discoveries: {
    summary: { total_hypotheses_tested: 42, by_verdict: { supported: 11, tentative: 7, not_supported: 24 } },
    governance: { pit_lock_from: '2026-05-28', sandbox_holdout_start: '2023-12-01' },
    discoveries: [
      {
        id: 'vol_1',
        category: 'volatility_structure',
        hypothesis: 'High VIX sessions precede wider 5-session moves.',
        independent_episodes: 80,
        effect: 0.015,
        t_nw: 7.63,
        p_holm: 0.0001,
        split_half_consistent: true,
        verdict: 'supported',
      },
      {
        id: 'dir_1',
        category: 'stock_panel_behavior',
        hypothesis: 'Volume trend predicts directional outperformance.',
        independent_episodes: 62,
        effect: -0.002,
        t_nw: -0.6,
        p_holm: 1.0,
        split_half_consistent: false,
        verdict: 'not_supported',
      },
    ],
  },
  horizons: {
    horizon_summary: [
      { horizon_sessions: 1, horizon_label: 'daily', entities_evaluated: 18, median_variance_ratio: 1.0, mean_wf_coverage80: 0.81, mean_wf_interval_score: 0.0427, holm_significant_non_random_walk: 0 },
      { horizon_sessions: 63, horizon_label: 'quarterly', entities_evaluated: 18, median_variance_ratio: 0.652, mean_wf_coverage80: 0.765, mean_wf_interval_score: 0.3227, holm_significant_non_random_walk: 5 },
    ],
    pit_stock_panel_summary: [
      { horizon_sessions: 63, horizon_label: 'quarterly', independent_episodes: 4, sample_sufficiency: 'insufficient_independent_episodes', note: 'Only 4 pre-holdout quarters.' },
    ],
  },
  fundamentals: {
    summary: { companies_covered: 20 },
    companies: [
      { ticker: 'AAPL', latest_quarterly: { filed: '2026-07-31', period_end: '2026-06-27', metrics: { revenue: 109417000000 }, derived: { revenue_yoy_pct: 0.1636, operating_margin: 0.3262, net_margin: 0.2723 } } },
    ],
  },
  macro: {
    summary: { alfred_series_loaded: ['DGS2', 'DGS10', 'FEDFUNDS'] },
    regime_contrasts: [
      { id: 'm1', regime_type: 'monetary_policy', asset: 'CMD_WTI', horizon_sessions: 63, high_regime: 'hiking', low_regime: 'cutting', diff: -0.1608, t_stat: -3.68, p_holm: 0.0123, verdict: 'supported' },
    ],
  },
  graph: {
    summary: { total_nodes: 152, total_edges: 171, by_node_type: { dataset: 5, hypothesis: 16, discovery: 42, finding: 40, experiment: 40, open_question: 9 } },
    nodes: [
      { id: 'dataset:pit_v4', node_type: 'dataset', family: 'stock', label: 'Survivorship-free US stock panel', status: 'active' },
      { id: 'open_question:pit_horizon_63s_sample', node_type: 'open_question', family: 'multi_horizon', label: 'Accumulate additional pre-holdout quarters', status: 'open' },
    ],
  },
  commissioned: {
    requests: [
      { request_id: 'req_abc123', requested_by_agent: 'claire', dataset: 'sandbox_v1', target: 'range_5s', stage: 'full', status: 'published', result: { verdict: 'supported' } },
    ],
  },
  macroAnalogs: {
    outcome_distribution: { n_analogs: 12, pct_positive: 0.667, median: 0.012, p10: -0.04, p90: 0.06, spread_ratio_vs_unconditional: 1.05 },
    analogs: [{ session: '2008-03-28', observed_session: '2008-04-28', distance: 0.28, forward_return: -0.02 }],
  },
}

const getMock = vi.fn(async (path) => {
  if (path.startsWith('/alpha-engine/public/laboratory')) return LAB_PAYLOAD
  if (path.startsWith('/alpha-engine/public/analogs')) {
    return {
      outcome_distribution: { n_analogs: 10, pct_positive: 0.7, median: 0.025, p10: -0.03, p90: 0.08, spread_ratio_vs_unconditional: 0.95 },
      analogs: [{ session: '2025-05-01', observed_session: '2025-06-02', distance: 0.41, forward_return: 0.031 }],
    }
  }
  throw new Error('unexpected path ' + path)
})

vi.mock('../../../api/client', () => ({ get: getMock }))
const { default: LaboratoryTab } = await import('../LaboratoryTab')

function renderLab() {
  return render(
    <MemoryRouter initialEntries={['/alpha-engine/laboratory']}>
      <Routes>
        <Route path="/alpha-engine/laboratory" element={<LaboratoryTab />} />
      </Routes>
    </MemoryRouter>
  )
}

beforeEach(() => { getMock.mockClear() })

describe('LaboratoryTab', () => {
  it('renders discoveries, interactive analogs, multi-horizon, fundamentals/macro, graph, and commissioned queue without banned words', async () => {
    const { container } = renderLab()
    expect(await screen.findByText('Alpha Engine Scientific Laboratory')).toBeInTheDocument()
    expect(screen.getByText('42')).toBeInTheDocument()
    expect(screen.getByText('High VIX sessions precede wider 5-session moves.')).toBeInTheDocument()

    // Switch to Historical Analogs & switch mode to ticker
    fireEvent.click(screen.getByRole('tab', { name: 'Historical Analogs' }))
    expect(await screen.findByText('2008-03-28')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Analog mode'), { target: { value: 'ticker' } })
    expect(await screen.findByText('2025-05-01')).toBeInTheDocument()

    // Switch across remaining sections
    fireEvent.click(screen.getByRole('tab', { name: 'Multi-Horizon' }))
    expect(screen.getByText('0.652')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: 'Fundamentals & Macro' }))
    expect(screen.getByText('AAPL')).toBeInTheDocument()
    expect(screen.getByText('CMD_WTI')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: 'Knowledge Graph' }))
    expect(screen.getByText('open_question:pit_horizon_63s_sample')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: 'Commissioned Queue' }))
    expect(screen.getByText('req_abc123')).toBeInTheDocument()

    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})
