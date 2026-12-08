import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import * as api from '../researchApi'
import PublicationPage from '../PublicationPage'
import ResearchIndexPage from '../ResearchIndexPage'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
afterEach(() => vi.restoreAllMocks())
const author = { handle: 'victor', name: 'Victor', methodology: 'Macro regime rotation', mentality: 'Strategic allocator' }
const PUB = {
  id: 'f1', slug: 'risk-off-regime', status: 'published', title: 'Risk-off regime', symbol: null, session: '2026-12-04', author,
  claim: 'Backwardated term structure.', basis: 'SPY below its averages.', implications: ['Stay defensive.'], limitations: ['No direction.'],
  corrections: [{ session: '2026-12-05', note: '0.96 is contango.', correctedText: 'Mild contango.', by: 'TradeLoom' }], retraction: null,
  revisions: [{ revision: 1, session: '2026-12-04', status: 'published', actor: 'model' }, { revision: 2, session: '2026-12-05', status: 'published', actor: 'system' }],
  context: { id: 'o1', kind: 'objective', title: 'Name the macro regime', text: 'Which regime are we in?', invalidation: [] },
  citations: [{ relation: 'supports', title: 'Alpha Engine market regime for SPY', summary: 'VIX: 21.670000076293945.', sourceKind: 'engine', evidenceClass: 'descriptive', session: '2026-12-04' }],
  buildsOn: [], builtOnBy: [], debate: [], related: { sameSymbol: [], sameAuthor: [], latest: [{ id: 'f2', slug: 'nvda', title: 'NVDA move size', claim: 'Range.', symbol: 'NVDA', session: '2026-12-04', author: { handle: 'adrian', name: 'Adrian' } }] }
}
const at = path => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/research" element={<ResearchIndexPage />} /><Route path="/research/:id/:slug?" element={<PublicationPage />} /></Routes></MemoryRouter>)

describe('research publications', () => {
  it('reads as an article: corrected statement first, original struck, evidence cited, record kept', async () => {
    vi.spyOn(api, 'getPublication').mockResolvedValue(PUB)
    at('/research/f1')
    expect(await screen.findByRole('heading', { level: 1, name: 'Risk-off regime' })).toBeTruthy()
    expect(screen.getByTestId('rk-correction').textContent).toMatch(/Correction, Dec 5, 2026 · by TradeLoom0\.96 is contango\./)
    expect(screen.getByTestId('rk-correction').textContent).not.toMatch(/Corrected statement/)
    expect(screen.getByText('Mild contango.')).toBeTruthy()
    expect(screen.getByText('Backwardated term structure.').className).toBe('rk-superseded')
    expect(screen.getByTestId('rk-citations').textContent).toMatch(/VIX: 21\.67\.Supports · Alpha Engine, description · Dec 4, 2026/)
    expect(screen.getByTestId('publication-trail').textContent).toMatch(/Dec 4, 2026 · PublishedDec 5, 2026 · Corrected by TradeLoom/)
    expect(screen.getByRole('link', { name: /NVDA move size/ }).getAttribute('href')).toBe('/research/f2/nvda')
  })

  it('shows the investigation a finding continues, and the price since publication', async () => {
    const closes = Array.from({ length: 12 }, (_, i) => ({ session: `2026-11-${String(i + 20).padStart(2, '0')}`, close: 100 + i }))
    vi.spyOn(api, 'getPublication').mockResolvedValue({ ...PUB, corrections: [], symbol: 'SPY',
      context: { id: 'q2', kind: 'question', title: 'Do credit spreads confirm risk-off?', text: 'Do credit spreads confirm risk-off?', invalidation: [],
        followsUp: { title: 'Is TLT confirming risk-off?', status: 'investigating', session: '2026-12-01', answer: null, findings: [PUB.related.latest[0]] } } })
    const prices = vi.spyOn(api, 'getPublicationPrices').mockResolvedValue({ symbol: 'SPY', published: '2026-11-25', closes, since: { session: '2026-11-25', close: 105, last: closes.at(-1), change: 111 / 105 - 1, sessions: 6 } })
    at('/research/f1')
    expect(await screen.findByText('This continues an investigation Victor began on Dec 1: Is TLT confirming risk-off?')).toBeTruthy()
    expect(screen.getAllByRole('link', { name: /NVDA move size/ })[0].getAttribute('href')).toBe('/research/f2/nvda')
    expect(await screen.findByText('SPY since publication')).toBeTruthy()
    expect(prices).toHaveBeenCalledWith('f1')
  })

  it('explains a missing publication', async () => {
    vi.spyOn(api, 'getPublication').mockRejectedValue(Object.assign(new Error('nf'), { status: 404 }))
    at('/research/nope')
    expect(await screen.findByText('This publication is not available')).toBeTruthy()
  })

  it('lists publications with a lead story and filters by analyst', async () => {
    const list = vi.spyOn(api, 'listPublications').mockResolvedValue([{ ...PUB, claim: 'Mild contango.', corrected: true }, PUB.related.latest[0]])
    at('/research?analyst=victor')
    expect(await screen.findByRole('heading', { name: 'Risk-off regime' })).toBeTruthy()
    expect(list).toHaveBeenCalledWith({ limit: 24, offset: 0, handle: 'victor' })
    expect(screen.getByRole('button', { name: /Victor/ }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('Corrected')).toBeTruthy()
  })

  it('narrows to one stock from the stock page, keeping the analyst filter', async () => {
    const list = vi.spyOn(api, 'listPublications').mockResolvedValue([])
    at('/research?analyst=victor&symbol=lly')
    expect(await screen.findByText('Victor has not published a finding about LLY yet.')).toBeTruthy()
    expect(list).toHaveBeenCalledWith({ limit: 24, offset: 0, handle: 'victor', symbol: 'LLY' })
    expect(screen.getByRole('link', { name: 'LLY' }).getAttribute('href')).toBe('/assets/LLY')
    expect(screen.getByRole('button', { name: 'All stocks' })).toBeTruthy()
  })

  it('does not link non-equity symbols to /assets and labels macro citations accurately', async () => {
    vi.spyOn(api, 'getPublication').mockResolvedValue({
      ...PUB,
      id: 'm1',
      slug: 'macro-releases',
      title: 'Recent US Macroeconomic Releases',
      symbol: 'MACRO',
      corrections: [],
      verification: { marcusReviewed: true, analystModel: 'gpt-4o-mini', marcusModel: 'gpt-4o', claimChecksCount: 6 },
      citations: [{ relation: 'supports', title: 'MACRO fred_alfred (2026-12-04)', summary: 'DGS10: 5.01%', sourceKind: 'macro', evidenceClass: 'measured', sourceRef: 'fred:DGS10:2026-12-04:5.01', note: 'Original-source evidence (fred:DGS10:2026-12-04:5.01)', session: '2026-12-07' }],
    })
    at('/research/m1/macro-releases')
    expect(await screen.findByRole('heading', { level: 1, name: 'Recent US Macroeconomic Releases' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'MACRO' })).toBeNull()
    expect(screen.getByText('MACRO')).toBeTruthy()
    expect(screen.getByTestId('rk-citations').textContent).toMatch(/Macro release, measurement/)
    expect(screen.getByTestId('source-provenance-details').textContent).toMatch(/6 claims checked against cited sources/)
    expect(screen.getByTestId('source-provenance-details').textContent).toMatch(/Source ref fred:DGS10:2026-12-04:5\.01/)
  })

  it('splits semicolon-delimited basis into bullet points and clamps long excerpts', async () => {
    const longExcerpt = 'Item 7 MD&A overview. '.repeat(25).trim()
    vi.spyOn(api, 'getPublication').mockResolvedValue({
      ...PUB,
      id: 'b1',
      slug: 'basis-bullets',
      symbol: 'COST',
      basis: 'Net sales grew 11%.; Membership fee income remained resilient.',
      corrections: [],
      citations: [{ relation: 'supports', title: 'COST 10-K', summary: longExcerpt, sourceKind: 'filing', evidenceClass: 'measured', session: '2026-12-07' }],
    })
    at('/research/b1/basis-bullets')
    const basis = await screen.findByTestId('publication-basis')
    expect(basis.querySelectorAll('li').length).toBe(2)
    expect(screen.getByText('Read full excerpt')).toBeTruthy()
  })
})
