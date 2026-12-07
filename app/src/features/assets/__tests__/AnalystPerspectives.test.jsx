import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import * as api from '../../research/researchApi'
import AnalystPerspectives from '../AnalystPerspectives'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
afterEach(() => vi.restoreAllMocks())
const victor = { handle: 'victor', name: 'Victor', methodology: 'Macro regime rotation' }
const DATA = {
  symbol: 'ORCL',
  backdrop: { author: victor, stance: 'The regime is risk_off.', posture: 'defensive', session: '2026-12-04' },
  publications: [],
  perspectives: [{
    author: { handle: 'maya', name: 'Maya', methodology: 'Tech catalyst calendar' }, publications: 0, publication: null, questions: [],
    thesis: { id: 't', title: 'ORCL earnings as a catalyst', status: 'active', statement: 'The post-earnings move stays inside the range.', conviction: 0.5, convictionBasis: 'uncalibrated', reviewBy: '2026-12-16', since: '2026-12-04', wrongIf: ['The move closes outside $87–$109.'] },
    events: [{ id: 'w', title: 'ORCL Q2 earnings report', date: '2026-12-09', dateBasis: 'estimated', expectation: 'Inside the range.', check: { symbol: 'ORCL', lower: 87.03, upper: 109.22 }, grade: { result: 'fail', observedClose: 112.5, source: 'alpha-engine' } }]
  }]
}

describe('AnalystPerspectives', () => {
  it('shows each covering analyst’s thesis, events and graded expectation under the macro backdrop', async () => {
    vi.spyOn(api, 'getSymbolResearch').mockResolvedValue(DATA)
    render(<MemoryRouter><AnalystPerspectives symbol="ORCL" /></MemoryRouter>)
    expect(await screen.findByText('The post-earnings move stays inside the range.')).toBeTruthy()
    expect(screen.getByText('Conviction 50%, not yet calibrated · since Dec 4 · review by Dec 16, 2026')).toBeTruthy()
    expect(screen.getByText('The move closes outside $87–$109.', { exact: false })).toBeTruthy()
    expect(screen.getByRole('img', { name: "Maya's expectation for ORCL: 80% range 87.0 to 109.2, closed at 112.5 (outside)" })).toBeTruthy()
    expect(screen.getByText('Missed, graded by Alpha Engine')).toBeTruthy()
    expect(screen.getByText('Defensive · Victor, macro regime rotation · Dec 4')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Maya' }).getAttribute('href')).toBe('/u/maya')
  })

  it('distinguishes absent research from failed requests and renders factual company dossiers', async () => {
    vi.spyOn(api, 'getSymbolResearch').mockResolvedValueOnce({ ...DATA, perspectives: [], backdrop: null })
    const { unmount } = render(<MemoryRouter><AnalystPerspectives symbol="AAPL" /></MemoryRouter>)
    expect(await screen.findByText(/No analyst observations recorded for AAPL yet/)).toBeTruthy()
    unmount()

    vi.spyOn(api, 'getSymbolResearch').mockRejectedValueOnce(new Error('down'))
    const { unmount: unmountErr } = render(<MemoryRouter><AnalystPerspectives symbol="AAPL" /></MemoryRouter>)
    expect(await screen.findByText(/Analyst observations could not be loaded/)).toBeTruthy()
    unmountErr()

    vi.spyOn(api, 'getSymbolResearch').mockResolvedValueOnce({
      symbol: 'MSFT',
      backdrop: null,
      publications: [],
      perspectives: [{
        author: { handle: 'eleanor', name: 'Eleanor', methodology: 'Corporate fundamentals' },
        publications: 1,
        publication: null,
        events: [],
        questions: [],
        thesis: {
          id: 't2',
          title: 'MSFT Factual Company Dossier',
          status: 'investigating',
          statement: 'Commercial RPO rose 73% to $677B.',
          dossier: {
            recordKind: 'factual_company_dossier',
            lastAccession: '0001193125-26-323660',
            lastFilingDate: '2026-10-28',
            reportedMetrics: [{ metricKey: 'commercial_rpo', label: 'Commercial RPO', fiscalPeriod: 'Q1 2027', accountingBasis: 'operational', value: 677, unit: 'USD_B' }],
            managementStatements: [{ statementId: 's1', text: 'Azure capex remains elevated.', status: 'open', targetPeriod: 'FY2027' }]
          }
        }
      }]
    })
    render(<MemoryRouter><AnalystPerspectives symbol="MSFT" /></MemoryRouter>)
    expect(await screen.findByText('Factual company record')).toBeTruthy()
    expect(screen.getByText('Commercial RPO')).toBeTruthy()
    expect(screen.getByText('$677B')).toBeTruthy()
    expect(screen.getByText('Azure capex remains elevated.')).toBeTruthy()
  })
})
