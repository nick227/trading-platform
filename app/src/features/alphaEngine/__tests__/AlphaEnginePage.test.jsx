import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import AlphaEnginePage from '../AlphaEnginePage'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../api/client', () => ({ get: vi.fn() }))

import { get } from '../../../api/client'

const empty = { dataset_status: 'empty', as_of: null, total: 0, limit: 25, offset: 0, rows: [] }

function payload(path) {
  if (path.endsWith('/brief')) {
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
      strategies: empty,
      scores: empty,
    }
  }
  if (path.endsWith('/foundation')) {
    return {
      health: { overall: 'WARN' },
      heartbeats: { dataset_status: 'inactive', rows: [{ loop_type: 'optimizer', status: null, created_at: null }] },
      tables: [{ name: 'price_bars', present: true, row_count: 0, as_of: null, dataset_status: 'empty' }],
      coverage: { dataset_status: 'empty', timeframes: [], months: [] },
    }
  }
  if (path.endsWith('/market')) {
    return {
      prices: { dataset_status: 'stale', as_of: '2020-01-01', total: 1, limit: 25, offset: 0, rows: [{ ticker: 'AAPL', timeframe: '1d', timestamp: '2020-01-01', open: 1, high: 2, low: 1, close: 1.5, volume: 9 }] },
      timeframes: { dataset_status: 'stale', rows: [{ timeframe: '1d', row_count: 1, coverage_start: '2020-01-01', coverage_end: '2020-01-01' }] },
      bars: { dataset_status: 'stale', rows: [{ timestamp: '2020-01-01', close: 1.5 }] },
      selected_ticker: 'AAPL',
      selected_timeframe: '1d',
    }
  }
  if (path.endsWith('/discovery')) return { strategies: empty, candidates: empty, outcomes: empty, stats: empty }
  if (path.endsWith('/ml')) return { models: { ...empty, dataset_status: 'inactive' } }
  return { records: empty, runs: empty, series: { predicted: [], actual: [] }, definitions: empty, performance: empty, regimes: empty, evolution: empty, signals: empty, rankings: empty, recommendations: empty, raw_events: empty, scored_events: empty, mra_outcomes: empty }
}

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/alpha-engine/*" element={<AlphaEnginePage />} /></Routes>
    </MemoryRouter>
  )
}

describe('AlphaEnginePage', () => {
  it('opens on the research call and keeps the other views on their own urls', async () => {
    get.mockImplementation((path) => Promise.resolve(payload(path)))
    renderAt('/alpha-engine')

    expect(await screen.findByRole('heading', { name: 'Alpha Engine' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Research' })).toHaveAttribute('href', '/alpha-engine')
    expect(screen.getByRole('link', { name: 'Performance' })).toHaveAttribute('href', '/alpha-engine/performance')
    expect(screen.getByRole('link', { name: 'Prices' })).toHaveAttribute('href', '/alpha-engine/prices')
    expect(screen.getByRole('link', { name: 'Records' })).toHaveAttribute('href', '/alpha-engine/records')
    expect(screen.getByRole('heading', { name: 'Latest signals' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Symbol' })).toBeInTheDocument()
    expect(screen.getAllByText('47.7%').length).toBeGreaterThan(0)
    expect(screen.getByText('No proven edge')).toBeInTheDocument()
    expect(screen.getByText('+4.0%')).toBeInTheDocument()
    expect(screen.getAllByRole('table')).toHaveLength(1)
    expect(screen.queryByText('price_bars')).not.toBeInTheDocument()
    expect(screen.queryByText('0.476898')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Tasks' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'Performance' }))
    expect(await screen.findByRole('heading', { name: 'Screen results, 5 sessions' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Strategy accuracy' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Predicted and actual return' })).toBeInTheDocument()
    expect(screen.getByText('21.9%')).toBeInTheDocument()
    expect(screen.getByText('stale')).toBeInTheDocument()
    expect(screen.queryByText('AAPL')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'Prices' }))
    expect(await screen.findByRole('heading', { name: 'Latest prices' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'AAPL close' })).toBeInTheDocument()
    expect(screen.getByText('AAPL')).toBeInTheDocument()
    expect(screen.getByText('$1.50')).toBeInTheDocument()
    expect(screen.getAllByText('stale').length).toBeGreaterThan(0)
    expect(screen.queryByText('price_bars')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'Records' }))
    expect(await screen.findByText('Loop status')).toBeInTheDocument()
    expect(screen.getAllByText('inactive').length).toBeGreaterThan(0)
    expect(screen.getAllByText('empty').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('button', { name: 'Export' }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByText('loop_heartbeats')).not.toBeInTheDocument()
    expect(screen.queryByText('No row selected')).not.toBeInTheDocument()
  })
})