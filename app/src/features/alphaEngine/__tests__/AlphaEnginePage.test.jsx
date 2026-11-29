import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import AlphaEnginePage from '../AlphaEnginePage'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

vi.mock('../../../api/client', () => ({ get: vi.fn() }))

import { get } from '../../../api/client'

const empty = { dataset_status: 'empty', as_of: null, total: 0, limit: 25, offset: 0, rows: [] }

const STRATEGIES = [
  'realness_repricer',
  'narrative_lag',
  'silent_compounder',
  'ownership_vacuum',
  'balance_sheet_survivor',
  'sniper_coil',
  'volatility_breakout',
]

function payload(path) {
  if (path.endsWith('/foundation')) {
    return {
      health: { overall: 'WARN' },
      heartbeats: { dataset_status: 'inactive', rows: [{ loop_type: 'optimizer', status: null, created_at: null, dataset_status: 'inactive' }] },
      tables: [{ name: 'price_bars', present: true, row_count: 0, as_of: null, dataset_status: 'empty' }],
      coverage: { dataset_status: 'empty', timeframes: [], months: [] },
      infrastructure: null,
    }
  }
  if (path.endsWith('/market')) {
    return {
      prices: { dataset_status: 'stale', as_of: '2020-01-01', total: 1, limit: 25, offset: 0, rows: [{ ticker: 'AAPL', timeframe: '1d', timestamp: '2020-01-01', open: 1, high: 2, low: 1, close: 1.5, volume: 9 }] },
      timeframes: { dataset_status: 'stale', rows: [{ timeframe: '1d', row_count: 1, coverage_start: '2020-01-01', coverage_end: '2020-01-01', dataset_status: 'stale' }] },
      bars: { dataset_status: 'stale', rows: [{ timestamp: '2020-01-01', close: 1.5, volume: 9 }] },
    }
  }
  if (path.endsWith('/discovery')) {
    return {
      strategies: {
        dataset_status: 'empty',
        rows: STRATEGIES.map((strategy_type) => ({ strategy_type, candidate_count: 0, max_score: null, threshold: 0.6, as_of: null, dataset_status: 'empty' })),
      },
      candidates: empty,
      outcomes: empty,
      stats: empty,
    }
  }
  if (path.endsWith('/ml')) {
    return {
      models: {
        dataset_status: 'inactive',
        total: 1,
        limit: 25,
        offset: 0,
        rows: [{ model_id: 'm1', horizon: '5d', train_start: '2020-01-01', train_end: '2020-06-01', passed_gate: 0, operational_status: 'inactive', weights_json: { mom: 0.2 }, feature_importance_json: { mom: 0.4 } }],
      },
    }
  }
  return { records: empty, runs: empty, series: { dataset_status: 'empty', predicted: [], actual: [] }, scores: empty, definitions: empty, performance: empty, regimes: empty, stability: empty, evolution: empty, signals: empty, rankings: empty, recommendations: empty, raw_events: empty, scored_events: empty, mra_outcomes: empty }
}

describe('AlphaEnginePage', () => {
  it('shows native datasets, including stale, empty, and inactive', async () => {
    get.mockImplementation((path) => Promise.resolve(payload(path)))
    render(<MemoryRouter><AlphaEnginePage /></MemoryRouter>)

    expect(await screen.findByRole('heading', { name: 'Alpha Engine' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Alpha Engine sections' })).toBeInTheDocument()
    expect(await screen.findByText('AAPL')).toBeInTheDocument()
    expect(screen.getAllByText('stale').length).toBeGreaterThan(0)
    expect(screen.getAllByText('empty').length).toBeGreaterThan(0)
    expect(screen.getAllByText('inactive').length).toBeGreaterThan(0)
    for (const name of STRATEGIES) expect(screen.getByText(name)).toBeInTheDocument()
    expect(screen.queryByText('/secret/alpha.db')).not.toBeInTheDocument()

    expect(screen.getAllByText('No rows').length).toBeGreaterThan(0)
    expect(screen.getAllByText('No row selected').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByText('AAPL'))
    expect(screen.getByText(/"ticker": "AAPL"/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Selected row · price_bars · latest per ticker' })).toBeInTheDocument()
  })
})
