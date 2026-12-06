import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const MACRO = {
  contract: 'alpha-engine-historical-analogs/v1',
  mode: 'macro',
  symbol: 'SPY',
  horizon_sessions: 21,
  query_state: { r5: -0.002, r21: -0.04, vol21: 0.018, vix: 21.5 },
  outcome_distribution: { n_analogs: 12, pct_positive: 0.583, median: 0.018, unconditional_median: 0.014, p10: -0.08, p90: 0.045 },
  analogs: [
    { session: '2008-03-28', observed_session: '2008-04-28', distance: 0.282, forward_return: 0.0617 },
  ],
  governance: { holdout_excluded: true, lock_from: '2023-12-01', episode_thinning_sessions: 21 },
  limitations: ['Descriptive historical comparison only.'],
}

const TICKER = {
  ...MACRO,
  mode: 'ticker',
  symbol: 'AAPL',
  analogs: [{ session: '2025-05-01', observed_session: '2025-05-30', distance: 0.19, forward_return: 0.041 }],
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

  it('switches between macro and ticker setups with plain-English takeaways', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/analogs']}>
        <Routes>
          <Route path="/alpha-engine/analogs" element={<AnalogsTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Outcome spread across matched periods')).toBeInTheDocument()
    expect(screen.getByText('2008-03-28')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Analog search mode'), { target: { value: 'ticker' } })
    expect(await screen.findByText('2025-05-01')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})
