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
  })
})
