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
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: AccuracyTab } = await import('../AccuracyTab')

describe('AccuracyTab', () => {
  beforeEach(() => getMock.mockClear())

  it('unifies range accuracy, multi-horizon calibration, and 7-metric grading rubric cleanly', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/accuracy']}>
        <Routes>
          <Route path="/alpha-engine/accuracy" element={<AccuracyTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('How often are the ranges right?')).toBeInTheDocument()
    expect(screen.getByText('1 year 80% calibration')).toBeInTheDocument()
    expect(screen.getByText('macro_indicator_within_range')).toBeInTheDocument()
    expect(screen.getByText('Beat baseline')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})
