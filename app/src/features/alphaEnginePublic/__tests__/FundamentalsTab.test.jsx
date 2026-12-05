import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const getMock = vi.fn(async (path) => {
  const p = String(path || '')
  if (p === '/alpha-engine/public/fundamentals') {
    return {
      contract: 'alpha-engine-fundamental-intelligence/v1',
      summary: { companies_covered: 20, total_filings_stored: 232 },
      companies: [{ ticker: 'AAPL' }, { ticker: 'MSFT' }],
      empirical_studies: [{ id: 'fund_rev_yoy', hypothesis: 'Post-filing 21s returns differ by revenue growth.', n_high: 20, n_low: 20, diff: 0.01, t_stat: 1.2, p_value: 0.23, verdict: 'not_supported' }],
    }
  }
  if (p.includes('ticker=MSFT')) {
    return {
      companies: [{
        ticker: 'MSFT',
        latest_quarterly: { filed: '2026-07-28', period_end: '2026-06-30', form: '10-Q', metrics: { revenue: 70e9 }, derived: { operating_margin: 0.44, net_margin: 0.35 } },
        history: [
          { filed: '2026-04-25', period_end: '2026-03-31', form: '10-Q', period_type: 'quarterly', metrics: { revenue: 65e9, eps_diluted: 3.1 }, derived: { operating_margin: 0.43, net_margin: 0.34 } },
          { filed: '2026-07-28', period_end: '2026-06-30', form: '10-Q', period_type: 'quarterly', metrics: { revenue: 70e9, eps_diluted: 3.4 }, derived: { operating_margin: 0.44, net_margin: 0.35 } },
        ],
      }],
    }
  }
  if (p.includes('ticker=AAPL')) {
    return {
      governance: { point_in_time_key: 'sec_filed_date', holdout_lock_from: '2026-05-28' },
      companies: [{
        ticker: 'AAPL',
        latest_quarterly: { filed: '2026-07-31', period_end: '2026-06-27', form: '10-Q', metrics: { revenue: 95e9 }, derived: { operating_margin: 0.326, net_margin: 0.26, revenue_yoy_pct: 0.163 } },
        history: [
          { filed: '2026-05-01', period_end: '2026-03-28', form: '10-Q', period_type: 'quarterly', metrics: { revenue: 90e9, eps_diluted: 1.65 }, derived: { operating_margin: 0.31, net_margin: 0.25 } },
          { filed: '2026-07-31', period_end: '2026-06-27', form: '10-Q', period_type: 'quarterly', metrics: { revenue: 95e9, eps_diluted: 1.75 }, derived: { operating_margin: 0.326, net_margin: 0.26, revenue_yoy_pct: 0.163 } },
        ],
      }],
    }
  }
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: FundamentalsTab } = await import('../FundamentalsTab')

describe('FundamentalsTab', () => {
  beforeEach(() => getMock.mockClear())

  it('switches companies, plots SEC filed-date charts, and shows filing provenance', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/fundamentals']}>
        <Routes>
          <Route path="/alpha-engine/fundamentals" element={<FundamentalsTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('AAPL Revenue ($B) by SEC Filed Date')).toBeInTheDocument()
    expect(screen.getByText('AAPL Filing Provenance Ledger (2 filings)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'MSFT' }))
    expect(await screen.findByText('MSFT Revenue ($B) by SEC Filed Date')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})
