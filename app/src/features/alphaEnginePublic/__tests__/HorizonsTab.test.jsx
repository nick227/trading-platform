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
        { horizon_sessions: 1, horizon_label: 'daily', entities_evaluated: 18, median_variance_ratio: 1.0, mean_wf_coverage80: 0.8106 },
        { horizon_sessions: 252, horizon_label: 'annual', entities_evaluated: 15, median_variance_ratio: 0.9424, mean_wf_coverage80: 0.70 },
      ],
      pit_stock_panel_summary: [
        { horizon_sessions: 5, horizon_label: 'weekly', independent_episodes: 62, sample_sufficiency: 'sufficient', median_return: 0.0028 },
        { horizon_sessions: 252, horizon_label: 'annual', independent_episodes: 1, sample_sufficiency: 'insufficient_independent_episodes', note: 'Only 1 non-overlapping year before holdout.' },
      ],
      entity_horizon_records: [
        { entity: 'SPY', asset_class: 'equity_index', horizon_sessions: 1, annualized_vol: 0.18, variance_ratio: 1.0, p10: -0.01, p90: 0.01, walkforward_range80: { coverage80: 0.81 } },
        { entity: 'XLE', asset_class: 'sector_etf', horizon_sessions: 252, annualized_vol: 0.25, variance_ratio: 0.91, p10: -0.15, p90: 0.28, walkforward_range80: { coverage80: 0.78 } },
      ],
    }
  }
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: HorizonsTab } = await import('../HorizonsTab')

describe('HorizonsTab', () => {
  beforeEach(() => getMock.mockClear())

  it('renders 1 day to 1 year horizons, switches metric cleanly, and discloses single-stock limits', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/horizons']}>
        <Routes>
          <Route path="/alpha-engine/horizons" element={<HorizonsTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Scaling & range hit rate across horizons')).toBeInTheDocument()
    expect(screen.getByText('Too short')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Select asset group'), { target: { value: 'sector_etf' } })
    expect(screen.getByText('XLE')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: '80% range hit rate' }))
    expect(screen.getByRole('tab', { name: '80% range hit rate' })).toHaveAttribute('aria-selected', 'true')
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})
