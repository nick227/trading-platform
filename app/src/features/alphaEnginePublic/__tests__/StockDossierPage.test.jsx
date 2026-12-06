import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const getMock = vi.fn(async (path) => {
  if (String(path || '').startsWith('/alpha-engine/public/stocks/AAPL/dossier')) {
    return {
      contract: 'alpha-engine-stock-dossier/v1',
      governance: { point_in_time_key: 'sec_filed_date', holdout_used: false, holdout_lock_from: '2026-05-28' },
      identity: {
        ticker: 'AAPL',
        name: 'Apple Inc.',
        sector: 'Technology',
        industry: 'Consumer Hardware & Ecosystem',
      },
      plain_summary: [
        'Apple Inc. (AAPL) in Technology last filed quarterly SEC numbers on 2026-05-01.',
        'Within its sector, the company shows higher operating margin than 67% of tracked Technology peers.',
      ],
      uncertainty_and_behavior: {
        trailing: { as_of_session: '2026-12-04', last_close: 242.5 },
        price_range: {
          close: 242.5,
          featureSession: '2026-12-04',
          horizons: {
            '21': { lower80: 224.0, lower50: 233.0, upper50: 252.0, upper80: 261.0 },
          },
        },
      },
      industry_comparison: {
        company: {
          sector_percentiles: { revenue_yoy_pct: 61, operating_margin: 67, balance_sheet_stability: 45 },
          peer_tickers: ['MSFT', 'NVDA'],
        },
      },
      fundamentals: {
        history: [
          { filed: '2026-02-01', period_end: '2025-12-27', form: '10-Q', period_type: 'quarterly', metrics: { revenue: 120e9 }, derived: { operating_margin: 0.31, net_margin: 0.26, revenue_yoy_pct: 0.08, debt_to_equity: 1.1 } },
          { filed: '2026-05-01', period_end: '2026-03-28', form: '10-Q', period_type: 'quarterly', metrics: { revenue: 95e9 }, derived: { operating_margin: 0.32, net_margin: 0.25, revenue_yoy_pct: 0.12, debt_to_equity: 1.2 } },
        ],
      },
      historical_analogs: {
        outcome_distribution: { sample_size: 20, p10: -0.05, p50: 0.02, p90: 0.09 },
      },
      scientific_evidence: {
        syntheses: [{ synthesis_id: 'syn_corporate_fundamentals_and_drift', title: 'What Corporate Financial Statements Actually Tell Us', dek: 'High revenue growth alone did not predict post-filing drift.', topic: 'Corporate Fundamentals' }],
        contradictions: [{ contradiction_id: 'contra_company_quality_vs_short_drift', title: 'Sectors differ in operating margins yet filings rarely predict 21-day drift', status: 'regime_explained', plain_explanation: 'Financial statements explain business durability rather than short-term drift.' }],
        records: [{ record_id: 'fundamental_study:fund_high_vs_low_rev_yoy_post_21s_ret', title: 'Post-filing 21s returns do not separate high vs low growth', status: 'unsupported' }],
      },
      limitations: ['SEC filings are indexed strictly by public SEC filed dates.'],
    }
  }
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: StockDossierPage } = await import('../StockDossierPage')

describe('StockDossierPage', () => {
  beforeEach(() => getMock.mockClear())

  it('renders unified dossier with price band, peer percentiles, chart switcher, analogs, and research links', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/stocks/AAPL']}>
        <Routes>
          <Route path="/alpha-engine/stocks/:ticker" element={<StockDossierPage />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Apple Inc. (AAPL)')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'AAPL stock page' })).toHaveAttribute('href', '/assets/AAPL')
    expect(screen.getByText('Expected price range')).toBeInTheDocument()
    expect(screen.getByText('How AAPL compares in Technology')).toBeInTheDocument()
    expect(screen.getByText('67th pct')).toBeInTheDocument()
    expect(screen.getByText('MSFT')).toBeInTheDocument()
    expect(screen.getByText('Financial history by SEC filing date')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Profit margins' }))
    expect(screen.getByText('Profit margins')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Comparable historical periods')).toBeInTheDocument()
    expect(screen.getByText('What Corporate Financial Statements Actually Tell Us')).toBeInTheDocument()
    expect(screen.getByText('Sectors differ in operating margins yet filings rarely predict 21-day drift')).toBeInTheDocument()
    expect(screen.getByText('Disagreement')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})
