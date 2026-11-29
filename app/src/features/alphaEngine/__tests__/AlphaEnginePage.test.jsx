import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import AlphaEnginePage from '../AlphaEnginePage'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../api/client', () => ({ get: vi.fn() }))

import { get } from '../../../api/client'

const empty = { dataset_status: 'empty', as_of: null, total: 0, limit: 25, offset: 0, rows: [] }

function payload(path) {
  if (!path.endsWith('/brief')) return empty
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

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/alpha-engine/*" element={<AlphaEnginePage />} /></Routes>
    </MemoryRouter>
  )
}

describe('AlphaEnginePage', () => {
  it('puts the call and the screen record on one page', async () => {
    get.mockImplementation((path) => Promise.resolve(payload(path)))
    renderAt('/alpha-engine')

    expect(await screen.findByRole('heading', { name: 'Alpha Engine' })).toBeInTheDocument()
    expect(screen.getByText('The current call, and how often that kind of call has been right.')).toBeInTheDocument()
    expect(screen.getByText('Buy')).toBeInTheDocument()
    expect(screen.getByText('No proven edge')).toBeInTheDocument()
    expect(screen.getAllByText('47.7%').length).toBeGreaterThan(0)
    expect(screen.getByText('48.7%')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Symbols in this call' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Symbol' })).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Direction' })).not.toBeInTheDocument()
    expect(screen.getByText('+4.0%')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'How the screens have done, 5 sessions' })).toBeInTheDocument()
    expect(screen.getByText('Win rate')).toBeInTheDocument()
    expect(screen.getByText('21.9%')).toBeInTheDocument()
    expect(screen.getByText('stale')).toBeInTheDocument()
    expect(screen.getAllByRole('table')).toHaveLength(1)
    expect(screen.queryByRole('link', { name: 'Prices' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Results' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Strategy accuracy' })).not.toBeInTheDocument()
    expect(screen.queryByText('0.476898')).not.toBeInTheDocument()
  })

  it('sends the retired section urls back to the call', async () => {
    get.mockImplementation((path) => Promise.resolve(payload(path)))
    renderAt('/alpha-engine/prices')
    expect(await screen.findByText('No proven edge')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Latest prices' })).not.toBeInTheDocument()
  })
})