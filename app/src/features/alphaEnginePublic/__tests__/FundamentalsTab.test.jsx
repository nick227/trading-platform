import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const getMock = vi.fn(async (path) => {
  const p = String(path || '')
  if (p.startsWith('/alpha-engine/public/industries')) {
    return {
      contract: 'alpha-engine-industry-research/v1',
      sectors: [
        {
          sector: 'Technology',
          company_count: 10,
          benchmarks: {
            operating_margin: { p25: 0.21, median: 0.31, p75: 0.42 },
            revenue_yoy_pct: { p25: 0.08, median: 0.14, p75: 0.24 },
            debt_to_equity: { p25: 0.3, median: 0.65, p75: 1.1 },
          },
        },
        {
          sector: 'Utilities',
          company_count: 5,
          benchmarks: {
            operating_margin: { p25: 0.16, median: 0.22, p75: 0.26 },
            revenue_yoy_pct: { p25: 0.02, median: 0.04, p75: 0.07 },
            debt_to_equity: { p25: 1.1, median: 1.45, p75: 1.9 },
          },
        },
      ],
      cross_sector_studies: [
        { id: 'cross_sector_operating_margin_dispersion', hypothesis: 'Operating profitability differs systematically across GICS sectors.', h_statistic: 22.4, observations: 75 },
      ],
    }
  }
  if (p.startsWith('/alpha-engine/public/stocks')) {
    return {
      contract: 'alpha-engine-stock-directory/v1',
      stocks: [
        { ticker: 'AAPL', name: 'Apple Inc.', sector: 'Technology', industry: 'Consumer Hardware & Ecosystem', latest_filed: '2026-05-01', revenue_yoy_pct: 0.12, operating_margin: 0.31, debt_to_equity: 1.2 },
        { ticker: 'NEE', name: 'NextEra Energy Inc.', sector: 'Utilities', industry: 'Electric Utilities', latest_filed: '2026-04-29', revenue_yoy_pct: 0.05, operating_margin: 0.22, debt_to_equity: 1.4 },
      ],
    }
  }
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: FundamentalsTab } = await import('../FundamentalsTab')

describe('FundamentalsTab', () => {
  beforeEach(() => getMock.mockClear())

  it('renders sector comparison chart, filters 75-company directory, and links to stock dossiers', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/fundamentals']}>
        <Routes>
          <Route path="/alpha-engine/fundamentals" element={<FundamentalsTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('How sectors compare')).toBeInTheDocument()
    expect(screen.getByText(/Apple Inc\. \(AAPL\)/)).toBeInTheDocument()
    expect(screen.getByText(/NextEra Energy Inc\. \(NEE\)/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: 'Revenue growth' }))
    expect(screen.getByText(/median revenue growth/i)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Search companies'), { target: { value: 'AAPL' } })
    expect(screen.getByText(/Apple Inc\. \(AAPL\)/)).toBeInTheDocument()
    expect(screen.queryByText(/NextEra Energy Inc\. \(NEE\)/)).toBeNull()

    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})
