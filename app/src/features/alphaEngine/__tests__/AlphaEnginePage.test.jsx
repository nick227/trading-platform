import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import AlphaEnginePage from '../AlphaEnginePage'
import { latestBatch } from '../researchBatch'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../api/client', () => ({ get: vi.fn() }))

import { get } from '../../../api/client'

const stamp = '2026-11-29T10:19:40Z'

function payload(path, params = {}) {
  if (path.endsWith('/foundation')) {
    return { health: { prices: { fresh: 153, expected: 154 }, predictions: { last_7d: 107, total: 2705 }, strategy_stats: { total: 31, active: 31 } } }
  }
  if (path.endsWith('/discovery')) {
    if (params.as_of) return { candidates: { total: 132, as_of: params.as_of, dataset_status: 'current' }, strategies: { rows: [] } }
    return {
      candidates: { total: 111270, as_of: '2026-11-30', dataset_status: 'current' },
      strategies: { rows: [{ strategy_type: 'silent_compounder', candidate_count: 16084, as_of: '2026-11-30', dataset_status: 'current' }] },
    }
  }
  if (path.endsWith('/predictions')) {
    if (params.offset) return { records: { total: 4, limit: 1, offset: 100, rows: [{ timestamp: '2026-11-27T00:00:00Z', strategy_id: 'older' }] } }
    return {
      records: {
        total: 4, limit: 100, offset: 0,
        rows: [
          { timestamp: stamp, strategy_id: 'cross-asset-relative-strength-v1', prediction: 'down' },
          { timestamp: stamp, strategy_id: 'technical-rsi-v1-1d', prediction: 'up' },
        ],
      },
    }
  }
  if (!path.endsWith('/brief')) return { dataset_status: 'empty', rows: [] }
  return {
    publication: {
      dataset_status: 'current', as_of: '2026-11-27', strategy: 'trend_momentum_v1',
      direction: 'BUY', horizon: '5d', confidence: 0.476898, verdict: 'no_proven_edge',
      holdout: { precision: 0.476898, baseline_rate: 0.487302, signals: 606 },
      call_count: 2,
      calls: [
        { ticker: 'NVDA', direction: 'BUY', horizon: '5d', confidence: 0.476898, entry_price: 100, momentum: 0.08, predicted_return: 0.04 },
        { ticker: 'MSFT', direction: 'BUY', horizon: '5d', confidence: 0.476898, entry_price: 100, momentum: 0.01, predicted_return: null },
      ],
    },
    discovery: { dataset_status: 'stale', as_of: '2026-11-19', horizon_days: 5, rows: [{ strategy: 'silent_compounder', n: 32, win_rate: 0.21875, avg_return: -0.023 }] },
    strategies: { dataset_status: 'stale', as_of: '2026-04-14', rows: [{ strategy_id: 'momentum_v3_default', horizon: '30d', prediction_count: 80, accuracy: 0.848, avg_return: -0.0459 }] },
    scores: { dataset_status: 'stale', as_of: '2026-04-09', rows: [{ ticker: 'AAPL', strategy_id: 'Technical_v2', timeframe: '1d', total_return_pred: 0.015, total_return_actual: -0.029 }] },
  }
}

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/alpha-engine/*" element={<AlphaEnginePage />} /></Routes>
    </MemoryRouter>
  )
}

describe('AlphaEnginePage', () => {
  it('leads with the engine, not one method’s signal', async () => {
    get.mockImplementation((path, params) => Promise.resolve(payload(path, params)))
    const view = renderAt('/alpha-engine')

    expect(await screen.findByText('No strategy has demonstrated sufficient predictive reliability to qualify.')).toBeInTheDocument()
    expect(view.container.querySelector('.ae-call')).toBeNull()
    expect(screen.getByText('−1.0 points')).toBeInTheDocument()
    expect(screen.getByText(/47\.7% hit rate against 48\.7% always buying/)).toBeInTheDocument()
    expect(screen.getByText(/This result is Trend momentum v1 only/)).toBeInTheDocument()
    expect(screen.getByText('Research activity')).toBeInTheDocument()
    expect(screen.getByText('153')).toBeInTheDocument()
    expect(screen.getByText('of 154')).toBeInTheDocument()
    expect(await screen.findByText('132')).toBeInTheDocument()
    expect(screen.queryByText('111,270')).not.toBeInTheDocument()
    expect(screen.queryByText('107')).not.toBeInTheDocument()
    expect(screen.getByText('31')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Latest Stock Forecasts' })).toBeInTheDocument()
    expect(screen.getByText('1 down')).toBeInTheDocument()
    expect(screen.getByText('1 up')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Market Discovery' })).toBeInTheDocument()
    expect(screen.getByText('16,084')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Discovery Performance, 5 sessions' })).toBeInTheDocument()
    expect(screen.getByText(/21\.9% of 32 finished up/)).toBeInTheDocument()
    expect(screen.getByText('−2.3%')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Forecast Accuracy' })).toBeInTheDocument()
    expect(screen.getByText('+1.5%')).toBeInTheDocument()
    expect(screen.getByText('−2.9%')).toBeInTheDocument()
    expect(screen.getByText(/0 of 1 matched the later direction/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Historical Strategy Performance' })).toBeInTheDocument()
    expect(screen.getByText(/Highest stored accuracy, not a holdout/)).toBeInTheDocument()
    expect(screen.getByText('84.8%')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Published Research Signals' })).toBeInTheDocument()
    expect(screen.getByText(/not a recommendation/)).toBeInTheDocument()
    expect(screen.queryByText('0.476898')).not.toBeInTheDocument()
  })

  it('counts a full prediction page only when the next row is older', () => {
    const rows = Array.from({ length: 100 }, () => ({ timestamp: 't', strategy_id: 'a' }))
    expect(latestBatch(rows, { timestamp: 'older' }, false)).toHaveLength(100)
    expect(latestBatch(rows, { timestamp: 't' }, false)).toBeNull()
    expect(latestBatch(rows, null, true)).toBeNull()
  })

  it('sends the retired section urls back to the engine', async () => {
    get.mockImplementation((path, params) => Promise.resolve(payload(path, params)))
    renderAt('/alpha-engine/prices')
    expect(await screen.findByText('No strategy has demonstrated sufficient predictive reliability to qualify.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Latest prices' })).not.toBeInTheDocument()
  })
})