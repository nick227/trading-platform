import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const getMock = vi.fn(async (path) => {
  if (String(path || '').startsWith('/alpha-engine/public/horizons')) {
    return {
      contract: 'alpha-engine-multi-horizon-science/v1',
      governance: { holdout_lock_from: '2023-12-01' },
      horizon_summary: [
        { horizon_sessions: 1, horizon_label: 'daily', entities_evaluated: 18, median_variance_ratio: 1.0, mean_wf_coverage80: 0.8106, mean_wf_interval_score: 0.042 },
        { horizon_sessions: 63, horizon_label: 'quarterly', entities_evaluated: 18, median_variance_ratio: 0.6519, mean_wf_coverage80: 0.765, mean_wf_interval_score: 0.119 },
      ],
      pit_stock_panel_summary: [
        { horizon_sessions: 5, horizon_label: 'weekly', independent_episodes: 62, sample_sufficiency: 'sufficient', median_return: 0.0028, p90_p10_spread: 0.1317 },
        { horizon_sessions: 63, horizon_label: 'quarterly', independent_episodes: 4, sample_sufficiency: 'insufficient_independent_episodes', note: 'Only 4 non-overlapping windows.' },
      ],
      entity_horizon_records: [
        { entity: 'SPY', asset_class: 'equity_index', horizon_sessions: 1, annualized_vol: 0.18, variance_ratio: 1.0, p10: -0.01, p90: 0.01, walkforward_range80: { coverage80: 0.81 } },
        { entity: 'XLE', asset_class: 'sector_etf', horizon_sessions: 63, annualized_vol: 0.25, variance_ratio: 0.72, p10: -0.1, p90: 0.12, walkforward_range80: { coverage80: 0.78 } },
      ],
    }
  }
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: HorizonsTab } = await import('../HorizonsTab')

describe('HorizonsTab', () => {
  beforeEach(() => getMock.mockClear())

  it('renders variance ratio & coverage charts and flags insufficient pit_v4 63s episodes', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/horizons']}>
        <Routes>
          <Route path="/alpha-engine/horizons" element={<HorizonsTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Variance-Ratio Scaling & 80% Range Calibration')).toBeInTheDocument()
    expect(screen.getByText('Insufficient episodes')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sector ETFs' }))
    expect(screen.getByText('XLE')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})
