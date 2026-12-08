import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const getMock = vi.fn(async (path) => {
  const p = String(path || '')
  if (p.startsWith('/alpha-engine/public/horizons')) {
    return {
      contract: 'alpha-engine-multi-horizon-science/v1',
      horizon_summary: [{ horizon_sessions: 1, horizon_label: 'daily', median_variance_ratio: 1.0, mean_wf_coverage80: 0.8 }],
      pit_stock_panel_summary: [],
      entity_horizon_records: [],
    }
  }
  if (p === '/alpha-engine/public/macro') {
    return {
      contract: 'alpha-engine-macro-intelligence/v1',
      summary: { regime_contrasts_tested: 52, holm_supported_contrasts: 1 },
      regime_contrasts: [],
      factor_sensitivities: [],
    }
  }
  if (p.startsWith('/alpha-engine/public/analogs')) {
    return {
      contract: 'alpha-engine-historical-analogs/v1',
      outcome_distribution: { n_analogs: 10, p10: -0.05, p90: 0.06, median: 0.01 },
      analogs: [],
    }
  }
  if (p === '/alpha-engine/public/evidence') {
    return { baseRates: { cells: 404, dataset: 'pit_v4', table_as_of: '2026-05-27', cells_with_enough_episodes: 80, cells_differ_from_normal: 0, cells_std_spread_differs: 41,
      notable_dispersion_cells: [{ view: 'market', cell: 'vix_high', horizon: 5, episodes: 120, std_spread_ratio: 1.6, std_spread_label: 'wider' }] } }
  }
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: MarketsTab } = await import('../MarketsTab')

describe('MarketsTab', () => {
  beforeEach(() => getMock.mockClear())

  it('switches seamlessly between Time Horizons, Economic Cycles, and Historical Analogs', async () => {
    render(
      <MemoryRouter initialEntries={['/alpha-engine/markets']}>
        <Routes>
          <Route path="/alpha-engine/markets" element={<MarketsTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Scaling & range hit rate across horizons')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Economic Cycles' }))
    expect(await screen.findByText('Returns across economic regimes')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Historical Analogs' }))
    expect(await screen.findByText('Outcome spread across matched periods')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Base Rates' }))
    expect(await screen.findByText('Historical base rates')).toBeInTheDocument()
    expect(screen.getByText(/table built/)).toBeInTheDocument()
    expect(screen.getByText('80 / 404')).toBeInTheDocument()
    expect(screen.getByText('vix_high')).toBeInTheDocument()
  })
})
