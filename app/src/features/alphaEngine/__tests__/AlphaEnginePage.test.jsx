import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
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
      strongest_experimental: [{
        label: 'trend_momentum_v1', family: 'research_publication', evidence: 'historical_simulation', n: 606,
        hit_rate: 0.476898, baseline_always_up: 0.487302, edge_vs_baseline: -0.010404, verified: false,
        validation: 'no_proven_edge', limitations: ['historical simulation, not a forward track record'],
      }],
      prediction_accuracy: {
        by_evidence_and_horizon: [
          { evidence: 'forward', horizon: '5d', n: 12, hit_rate: 0.4167, baseline_always_up: 0.5, edge_vs_baseline: -0.0833, mean_signed_return: -0.01, verified: false, validation: 'insufficient_sample (12 < 30)' },
          { evidence: 'historical_simulation', horizon: '7d', n: 40, hit_rate: 0.8, baseline_always_up: 0.8, edge_vs_baseline: 0, mean_signed_return: 0.01, verified: false, validation: 'hit_rate_not_above_baseline' },
        ],
        quarantined_excluded: 1,
        forward_pending: 100,
      },
      forecast_error: { forward: null, historical_simulation: [{ strategy_id: 'consensus-v1', n: 154, direction_hit_rate: 0.15, mean_abs_total_return_error: 0.018, evidence: 'historical_simulation' }] },
      price_range_forecasts: { historical_simulation: [
        { horizon_sessions: 5, evidence: 'historical_simulation', coverage80: 0.81, coverage50: 0.52, mean_width80_pct: 0.12, status: 'calibrated', forecasts: 1000 },
        { horizon_sessions: 21, evidence: 'historical_simulation', coverage80: 0.773, coverage50: 0.48, mean_width80_pct: 0.2, status: 'calibrated', forecasts: 900 },
      ], forward: [] },
      strategy_effectiveness: {
        forward: [],
        predictions: [],
        discovery: [{ strategy: 'silent_compounder', horizon_sessions: 5, evidence: 'historical_simulation', n: 32, hit_rate: 0.21875, mean_signed_return: -0.023, quality: 'suspect', quality_flags: ['legacy stop-loss cap'], verified: false }],
      },
      research_publication: { strategy: 'trend_momentum_v1', verdict: 'no_proven_edge', holdout_hit_rate: 0.476898, baseline_always_up: 0.487302, holdout_signals: 606, evidence: 'historical_simulation', verified: false },
      latest_findings: [{ kind: 'research_publication', finding: 'trend momentum holdout missed its baseline' }],
      ml: { models: 163, servable: 0, inference_active: false, note: 'out-of-sample validation is not stored' },
      unavailable: [
        { metric: 'verified_headline', reason: 'no forward result has passed validation yet' },
        { metric: 'forward_forecast_error', reason: 'no deployed forward strategy emits a return magnitude' },
      ],
    }
  }
  if (path.endsWith('/predictions')) {
    return {
      records: {
        total: 2, limit: 25, offset: 0,
        rows: [
          { ticker: 'NVDA', strategy_id: 'cross-asset-relative-strength-v1', prediction: 'down', horizon: '30d', entry_price: 140.2, confidence: 0.62, timestamp: '2026-11-29T10:19:40Z' },
          { ticker: 'AAPL', strategy_id: 'trend_momentum_v1', prediction: 'up', horizon: '5d', entry_price: 358.54, timestamp: '2026-11-27T15:00:00Z' },
        ],
      },
      scores: { rows: [
        { ticker: 'MSFT', total_return_pred: 0.026, total_return_actual: 0.065, created_at: '2026-04-09' },
        { ticker: 'TSLA', total_return_pred: 4.8, total_return_actual: 5.2, created_at: '2026-04-08' },
      ] },
    }
  }
  if (path.endsWith('/forecasts')) {
    return {
      method: { not_forecast: { direction: 'no validated directional skill' } },
      latest: {
        total: 278,
        rows: [
          { ticker: 'NVDA', horizon_sessions: 5, feature_session: '2026-11-27', close: 140.2, lower80: 128, lower50: 134, median: 141, upper50: 148, upper80: 156, median_move_pct: 0.006, experimental_direction: { tilt: 'above the universe median', qualified: false } },
          { ticker: 'NVDA', horizon_sessions: 30, feature_session: '2026-11-27', close: 140.2, lower80: 120, median: 150, upper80: 170, median_move_pct: 0.006 },
        ],
      },
      history: [
        { ticker: 'NVDA', horizon_sessions: 5, feature_session: '2026-11-20', close: 130 },
        { ticker: 'NVDA', horizon_sessions: 5, feature_session: '2026-11-27', close: 140.2, lower80: 128, lower50: 134, median: 141, upper50: 148, upper80: 156 },
      ],
    }
  }
  if (path.endsWith('/discovery')) {
    return { candidates: { rows: [{ symbol: 'COST', strategy_type: 'silent_compounder', score: 0.91, reason: 'optimal vol (0.020) + positive drift', as_of_date: '2026-11-30' }] } }
  }
  if (path.endsWith('/brief')) {
    return {
      publication: {
        strategy: 'trend_momentum_v1',
        calls: [{ ticker: 'AAPL', direction: 'BUY', horizon: '5d', entry_price: 358.54, confidence: 0.476898, momentum: 0.028, predicted_return: null }],
      },
      strategies: { dataset_status: 'stale', rows: [{ strategy_id: 'old_method', horizon: '5d', prediction_count: 8, accuracy: 0.8, avg_return: 0.02 }] },
      scores: { dataset_status: 'stale', rows: [{ ticker: 'MSFT', strategy_id: 'consensus-v1', direction_hit_rate: 0.15, total_return_pred: 0.02, total_return_actual: 0.01 }] },
    }
  }
  return { dataset_status: 'empty', rows: [] }
}

function renderAt(path) {
  get.mockImplementation((requestPath) => Promise.resolve(payload(requestPath)))
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/admin/alpha-engine/*" element={<AlphaEnginePage />} /></Routes>
    </MemoryRouter>
  )
}

describe('AlphaEnginePage', () => {
  it('opens as a research dashboard and keeps the forecast table short', async () => {
    renderAt('/admin/alpha-engine')
    expect(await screen.findByText('81.0%')).toBeInTheDocument()
    expect(screen.getByText('77.3%')).toBeInTheDocument()
    expect(await screen.findByText('139')).toBeInTheDocument()
    expect(screen.getByText(/Later prices inside the 5 sessions range/)).toBeInTheDocument()
    expect(screen.queryByText('No verified result')).not.toBeInTheDocument()
    expect(screen.queryByText('−1.0 points')).not.toBeInTheDocument()
    expect(screen.queryByText(/47.7% vs 48.7%/)).not.toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Latest stock forecasts' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Median price' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Expected move' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Forecast period' })).toBeInTheDocument()
    expect(screen.getByText('$141.00')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '50% lower' })).toBeInTheDocument()
    expect(screen.getByText('Above the universe median. Experimental, not supported.')).toBeInTheDocument()
    expect(screen.getByText('Not established above always buying')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confidence' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Forecast results' })).not.toBeInTheDocument()
    expect(screen.queryByText('+480.0%')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Strategy effectiveness' })).toBeInTheDocument()
    expect(screen.getByText('Above baseline')).toBeInTheDocument()
    expect(screen.getByText('Trend Momentum')).toBeInTheDocument()
    expect(screen.getByText(/matched the later direction/)).toBeInTheDocument()
    expect(await screen.findByText('COST')).toBeInTheDocument()
    expect(screen.getByText('Low volatility and rising prices')).toBeInTheDocument()
    expect(screen.getByText(/next trading session after the last close/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Research activity' })).toBeInTheDocument()
    expect(get).toHaveBeenCalledWith('/alpha-engine/console/summary', {})
  })

  it('gives predictions one sortable table and shows a stored price range', async () => {
    renderAt('/admin/alpha-engine/predictions')
    expect(await screen.findByRole('heading', { name: 'Predictions' })).toBeInTheDocument()
    expect(screen.getByText('NVDA')).toBeInTheDocument()
    expect(screen.getByText('AAPL')).toBeInTheDocument()
    expect(screen.getByText('$120.00')).toBeInTheDocument()
    expect(screen.getByText(/100 forecasts still open/)).toBeInTheDocument()
    const symbols = screen.getAllByRole('row').map((row) => row.textContent)
    fireEvent.click(screen.getByRole('button', { name: 'Symbol' }))
    const sorted = screen.getAllByRole('row').map((row) => row.textContent)
    expect(sorted[1]).not.toBe(symbols[1])
  })

  it('keeps performance on its own page', async () => {
    renderAt('/admin/alpha-engine/performance')
    expect(await screen.findByRole('heading', { name: 'Historical accuracy' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Forward accuracy' })).toBeInTheDocument()
    expect(screen.getByText('41.7%')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Price-range coverage' })).toBeInTheDocument()
  })

  it('keeps research and the data gaps on their own pages', async () => {
    renderAt('/admin/alpha-engine/research')
    expect(await screen.findByRole('heading', { name: 'Published research' })).toBeInTheDocument()
    expect(screen.getByText('1 of 1 discovery group is unreliable')).toBeInTheDocument()
    expect(screen.getByText('legacy stop-loss cap')).toBeInTheDocument()
    expect(screen.getByText(/Inference is inactive/)).toBeInTheDocument()

    renderAt('/admin/alpha-engine/data')
    expect(await screen.findByRole('heading', { name: 'Not calculated' })).toBeInTheDocument()
    expect(screen.getByText('no deployed forward strategy emits a return magnitude')).toBeInTheDocument()
    expect(await screen.findByText('Old method')).toBeInTheDocument()
  })

  it('sends a retired prices url back to the overview', async () => {
    renderAt('/admin/alpha-engine/prices')
    expect(await screen.findByRole('heading', { name: 'Latest stock forecasts' })).toBeInTheDocument()
  })
})
