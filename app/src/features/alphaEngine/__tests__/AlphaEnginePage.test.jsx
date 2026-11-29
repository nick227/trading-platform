import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import AlphaEnginePage from '../AlphaEnginePage'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../api/client', () => ({ get: vi.fn() }))

import { get } from '../../../api/client'

function payload(path) {
  if (path.endsWith('/summary')) {
    return {
      summary_contract: 'alpha-engine-summary/v1',
      headline: { status: 'no_verified_result', items: [] },
      prediction_accuracy: {
        by_evidence_and_horizon: [
          { evidence: 'forward', horizon: '5d', n: 12, hit_rate: 0.4167, baseline_always_up: 0.5, edge_vs_baseline: -0.0833, mean_signed_return: -0.01, verified: false, validation: 'insufficient_sample (12 < 30)' },
          { evidence: 'historical_simulation', horizon: '7d', n: 40, hit_rate: 0.8, baseline_always_up: 0.8, edge_vs_baseline: 0, mean_signed_return: 0.01, verified: false, validation: 'hit_rate_not_above_baseline' },
        ],
        quarantined_excluded: 1,
        forward_pending: 100,
      },
      forecast_error: { forward: null, historical_simulation: [{ strategy_id: 'consensus-v1', n: 154, direction_hit_rate: 0.15, mean_abs_total_return_error: 0.018, evidence: 'historical_simulation' }] },
      strategy_effectiveness: {
        forward: [],
        discovery: [{ strategy: 'silent_compounder', horizon_sessions: 5, evidence: 'historical_simulation', n: 32, hit_rate: 0.21875, mean_signed_return: -0.023, quality: 'suspect', quality_flags: ['legacy stop-loss cap'], verified: false }],
      },
      research_publication: { strategy: 'trend_momentum_v1', verdict: 'no_proven_edge', holdout_hit_rate: 0.476898, baseline_always_up: 0.487302, holdout_signals: 606, evidence: 'historical_simulation', verified: false },
      unavailable: [
        { metric: 'verified_headline', reason: 'no forward result has passed validation yet' },
        { metric: 'forward_forecast_error', reason: 'no deployed forward strategy emits a return magnitude' },
      ],
    }
  }
  if (path.endsWith('/predictions')) {
    return {
      records: {
        rows: [
          { ticker: 'NVDA', strategy_id: 'cross-asset-relative-strength-v1', prediction: 'down', horizon: '30d', entry_price: 140.2 },
          { ticker: 'AAPL', strategy_id: 'trend_momentum_v1', prediction: 'up', horizon: '5d', entry_price: 358.54 },
        ],
      },
    }
  }
  if (path.endsWith('/brief')) {
    return {
      publication: {
        dataset_status: 'current', strategy: 'trend_momentum_v1', direction: 'BUY', horizon: '5d', call_count: 1,
        calls: [{ ticker: 'AAPL', direction: 'BUY', horizon: '5d', entry_price: 358.54, confidence: 0.476898, momentum: 0.028, predicted_return: null }],
      },
    }
  }
  return { dataset_status: 'empty', rows: [] }
}

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/alpha-engine/*" element={<AlphaEnginePage />} /></Routes>
    </MemoryRouter>
  )
}

describe('AlphaEnginePage', () => {
  it('leads with stock forecasts and shows measured results that have not passed', async () => {
    get.mockImplementation((path) => Promise.resolve(payload(path)))
    renderAt('/alpha-engine')

    expect(await screen.findByRole('heading', { name: 'Stock forecasts' })).toBeInTheDocument()
    expect(screen.getByText('NVDA')).toBeInTheDocument()
    expect(screen.getByText('AAPL')).toBeInTheDocument()
    expect(screen.getByText('No scored result for this method yet.')).toBeInTheDocument()
    expect(screen.getByText(/Accuracy 47.7%, baseline 48.7%/)).toBeInTheDocument()
    expect(screen.queryByText('No verified forecast')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Measured results' })).toBeInTheDocument()
    expect(screen.getAllByText('47.7%').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Historical simulation').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Not established above always buying/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/All methods/).length).toBeGreaterThan(0)
    expect(screen.getByText('41.7%')).toBeInTheDocument()
    expect(screen.getByText('100 still open')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Historical simulations' })).toBeInTheDocument()
    expect(screen.getByText('1 of 1 discovery group is unreliable')).toBeInTheDocument()
    expect(get).toHaveBeenCalledWith('/alpha-engine/console/summary', {})
  })

  it('sends retired section urls back to the engine', async () => {
    get.mockImplementation((path) => Promise.resolve(payload(path)))
    renderAt('/alpha-engine/prices')
    expect(await screen.findByRole('heading', { name: 'Stock forecasts' })).toBeInTheDocument()
  })
})