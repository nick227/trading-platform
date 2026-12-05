import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const getMock = vi.fn(async (path) => {
  const p = String(path || '')
  if (p === '/alpha-engine/public/evaluation') {
    return {
      contract: 'alpha-engine-research-evaluation/v1',
      summary: {
        directional_hypotheses_tested: 16,
        directional_hypotheses_supported: 0,
        base_rate_cells: 404,
        base_rate_mean_differences: 0,
        base_rate_std_dispersion_differences: 41,
        closed_paths_count: 2,
      },
      calibrated_ranges: { out_of_universe_simulation: { '5 sessions': { coverage80: 0.791, n: 73914 } } },
      multi_horizon_calibration: [
        { horizon_sessions: 1, mean_wf_coverage80: 0.8106 },
        { horizon_sessions: 5, mean_wf_coverage80: 0.7959 },
      ],
      version_benchmarks: {
        '5 sessions': [{ version: 'v1', forecasts: 15942, coverage80: 0.7946, quintile_spread: 0.0984, median_width: 0.2589, interval_score: 0.443 }],
        '21 sessions': [{ version: 'v3', forecasts: 15942, coverage80: 0.7951, quintile_spread: 0.0718, median_width: 0.2552, interval_score: 0.4385 }],
      },
      portfolio_range_benchmarks: [{ version: 'C_sym', coverage80: 0.779, baseline_sessions: 0.863, big_move: 0.694, median_width: 0.0714, interval_score: 0.118 }],
      lab_benchmark_comparisons: [
        { run_id: 'run_1', scenario_id: 'knn_macro_v1', baseline_name: 'price_range_v2', candidate_interval_score: 0.1036, baseline_interval_score: 0.1072, candidate_coverage80: 0.802, baseline_coverage80: 0.791 },
      ],
      check_grading_rubric: [
        { metric: 'close_within_range', category: 'Equity price range', baseline: 'Vol-scaled 80% interval', scoring: 'Winkler interval score', void_rule: 'Split discontinuity' },
        { metric: 'vix_term_structure_state', category: 'Volatility curve regime', baseline: 'Unconditional probabilities', scoring: 'Multi-class Brier score', void_rule: 'Missing VIX3M' },
      ],
      grading_contract: { contract: 'alpha-engine-check-grades/v1', calendar_version: 'xnys_2020_2028_v1' },
    }
  }
  if (p === '/alpha-engine/public/accuracy') return { backtest: [{ horizonSessions: 5, coverage80: 0.792 }] }
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: EvaluationTab } = await import('../EvaluationTab')

describe('EvaluationTab', () => {
  beforeEach(() => getMock.mockClear())

  it('renders calibration, benchmarks, move-size coverage, and grading rubric without banned words', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/evaluation']}>
        <Routes>
          <Route path="/alpha-engine/evaluation" element={<EvaluationTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Interval Calibration & Daily Move-Size Reliability')).toBeInTheDocument()
    expect(screen.getByText('Latest Benchmarked Lab Run: knn_macro_v1')).toBeInTheDocument()
    expect(screen.getByText('Deterministic Expectation Grading Framework')).toBeInTheDocument()
    expect(screen.getByText('vix_term_structure_state')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '21 sessions' }))
    expect(screen.getByText('v3')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})
