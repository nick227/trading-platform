import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const MACRO = {
  contract: 'alpha-engine-historical-analogs/v1',
  mode: 'macro',
  symbol: 'SPY',
  horizon_sessions: 21,
  features_used: ['r5', 'r21', 'vol21', 'vix', 'vix_to_vix3m'],
  query_state: { r5: -0.002, r21: -0.04, vol21: 0.018, vix: 21.5, vix_to_vix3m: 0.96 },
  outcome_distribution: { n_analogs: 12, unconditional_sample_size: 923, pct_positive: 0.583, median: 0.018, unconditional_median: 0.014, p10: -0.08, p90: 0.045, spread_ratio_vs_unconditional: 1.26, sample_quality: 'small_sample' },
  analogs: [
    { session: '2008-03-28', observed_session: '2008-04-28', distance: 0.282, forward_return: 0.0617, macro_context: { t10y2y: 1.83, baa10y: 3.41, dgs10_chg21: -0.32 } },
  ],
  governance: { holdout_excluded: true, lock_from: '2023-12-01', episode_thinning_sessions: 21 },
  limitations: ['Descriptive historical comparison only.'],
}

const TICKER = {
  ...MACRO,
  mode: 'ticker',
  symbol: 'AAPL',
  analogs: [{ session: '2025-05-01', observed_session: '2025-05-30', distance: 0.19, forward_return: 0.041, macro_context: {} }],
}

const getMock = vi.fn(async (path) => {
  const p = String(path || '')
  if (p.includes('mode=ticker')) return TICKER
  if (p.startsWith('/alpha-engine/public/analogs')) return MACRO
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: AnalogsTab } = await import('../AnalogsTab')

describe('AnalogsTab', () => {
  beforeEach(() => getMock.mockClear())

  it('switches between macro and ticker modes and renders analog distribution without banned words', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/analogs']}>
        <Routes>
          <Route path="/alpha-engine/analogs" element={<AnalogsTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Descriptive Outcome Distribution')).toBeInTheDocument()
    expect(screen.getByText('2008-03-28')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Analog search mode'), { target: { value: 'ticker' } })
    expect(await screen.findByText('2025-05-01')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})
