import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const getMock = vi.fn(async (path) => {
  if (path === '/alpha-engine/public/accuracy') {
    return {
      session: '2026-12-04',
      target: 0.8,
      live: [],
      liveScoring: { scored: 0, waiting: 1200 },
      backtest: [{ horizonSessions: 5, coverage80: 0.792, testDates: 51, forecasts: 6295, meanWidth80Pct: 0.12 }],
    }
  }
  if (path === '/alpha-engine/public/evaluation') {
    return {
      multi_horizon_calibration: [{ horizon_sessions: 252, mean_wf_coverage80: 0.70 }],
      lab_benchmark_comparisons: [{ run_id: 'r1', scenario_id: 'knn_macro_v1', baseline_name: 'price_range_v2', candidate_interval_score: 0.1036, baseline_interval_score: 0.1072 }],
      check_grading_rubric: [{ metric: 'macro_indicator_within_range', category: 'ALFRED macro release', baseline: 'Latest vintage prior to deadline', scoring: 'Winkler score' }],
    }
  }
  if (path === '/alpha-engine/public/methods') {
    return { contract: 'alpha-engine-outputs/v1', methods: [
      { id: 'price_range', title: 'Price range', status: 'production', class: 'session_calculation', method: 'price_range/v2', produces: '50% and 80% ranges of the close.', usedFor: ['display', 'research'] },
      { id: 'price_range_etf_shadow', title: 'Price range, ETF variant', status: 'shadow', class: 'session_calculation', method: 'price_range/v2-etf-shadow/v1', produces: 'Fund ranges.', usedFor: [] },
    ] }
  }
  if (path === '/alpha-engine/public/evidence') {
    return {
      familyTrials: [{ family: 'fm_zero_shot', trials: 5 }, { family: 'vol_estimators', trials: 14 }],
      closedPaths: [{ family: 'fm_zero_shot', reason: 'Chronos-Bolt small zero-shot worse than v2 alone' }],
    }
  }
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: AccuracyTab } = await import('../AccuracyTab')

describe('AccuracyTab', () => {
  beforeEach(() => getMock.mockClear())

  it('one Validation page: methods, ranges, benchmarks, approaches tested and grading', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/accuracy']}>
        <Routes>
          <Route path="/alpha-engine/accuracy" element={<AccuracyTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('How often are the ranges right?')).toBeInTheDocument()
    // Methods: live inventory, public status words, declared use
    expect(screen.getByText('Price range')).toBeInTheDocument()
    expect(screen.getByText('In use')).toBeInTheDocument()
    expect(screen.getByText('Being tested')).toBeInTheDocument()
    expect(screen.getByText('Pages, Analyst research')).toBeInTheDocument()
    expect(screen.getByText('Not used yet')).toBeInTheDocument()
    // Benchmarks and grading (former Evaluation page)
    expect(screen.getByText('Across horizons')).toBeInTheDocument()
    expect(screen.getByText('Beat baseline')).toBeInTheDocument()
    expect(screen.getByText('macro indicator within range')).toBeInTheDocument()
    // Approaches tested link into Research, closed paths keep their reason
    const ai = screen.getByRole('link', { name: 'AI time-series model' })
    expect(ai).toHaveAttribute('href', '/alpha-engine/library?q=fm_zero_shot')
    expect(screen.getByText(/Closed: Chronos-Bolt/)).toBeInTheDocument()
    expect(screen.getByText('14 trials')).toBeInTheDocument()
    // no duplicate grading block
    expect(screen.getAllByText('macro indicator within range')).toHaveLength(1)
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})
