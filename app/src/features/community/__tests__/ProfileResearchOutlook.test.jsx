import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
import ProfileResearchOutlook from '../profile/ProfileResearchOutlook'
import * as communityApi from '../communityApi'

const methodology = {
  name: 'Macro regime rotation',
  mentality: 'strategic_allocator',
  mentalityLabel: 'Strategic allocator',
  horizonLabel: '3–12 months',
  reviewCadence: 'Monthly allocation review',
  turnoverPerMonth: 2,
  approach: 'Names the current macro regime.',
  method: ['State the regime'],
  wakeConditions: ['A major macro release'],
  thesisRequires: ['The regime call'],
  selfEvaluation: 'Quarterly: were regime calls right?',
  inputs: [
    { id: 'news', label: 'Market news (Alpaca)', status: 'available' },
    { id: 'macro_calendar', label: 'Macro release calendar', status: 'planned' }
  ]
}

const empty = {
  handle: 'victor', methodology, asOfSession: '2026-12-07', outlook: null, latestEvaluation: null,
  objectives: [], theses: [], questions: [], upcoming: [], plans: [], resolved: [], activity: [], counts: {}
}

describe('ProfileResearchOutlook', () => {
  beforeEach(() => vi.restoreAllMocks())
  afterEach(() => cleanup())

  it('shows methodology, theses, labeled estimated events and paper-only plans', async () => {
    vi.spyOn(communityApi, 'loadProfileResearch').mockResolvedValue({
      ...empty,
      outlook: { openedSession: '2026-12-05', body: { stance: 'Late-cycle; favoring duration.', posture: '60% invested' } },
      voice: { expertise: ['Macro regimes'], perspective: 'What regime are we in?', style: 'Strategic and calm.', watchFor: 'Over-reading one indicator.' },
      objectives: [{ id: 'o1', status: 'active', title: 'Name the macro regime', body: { question: 'Which regime are we in?', reviewCadence: 'monthly' } }],
      theses: [{ id: 't1', status: 'active', symbol: 'TLT', title: 'Duration rally', body: { statement: 'Yields fall as growth slows.', conviction: 0.6, invalidationConditions: ['Core CPI re-accelerates'] }, evidence: { supports: 2, contradicts: 1 }, challenges: 1, dueSession: '2026-12-15' }],
      upcoming: [{ id: 'w1', status: 'scheduled', title: 'COST earnings', eventDate: '2026-12-11', eventDateBasis: 'estimated', body: { expectation: 'Comps at least 5%',
        check: { symbol: 'COST', metric: 'close_within_range', anchorSession: '2026-12-11', horizonSessions: 5, lower: 880, upper: 960 } } }],
      plans: [{ id: 'p1', status: 'armed', symbol: 'TLT', body: { condition: 'TLT closes above its 50-day average', action: 'buy', sizePctOfCapital: 5, expiresSession: '2026-12-31' } }],
      activity: [{ entryId: 't1', revision: 2, session: '2026-12-07', actor: 'model', label: 'activated a thesis', symbol: 'TLT', title: 'Duration rally' }]
    })
    render(<ProfileResearchOutlook handle="victor" displayName="Victor" />)
    expect(await screen.findByTestId('section-research-outlook')).toBeTruthy()
    expect(screen.getByTestId('research-mentality').textContent).toBe('Strategic allocator')
    expect(screen.getByTestId('research-stance').textContent).toMatch(/Late-cycle/)
    const theses = screen.getByTestId('research-theses')
    expect(within(theses).getByText(/Would change its mind: Core CPI/)).toBeTruthy()
    expect(within(theses).getByText(/uncalibrated/)).toBeTruthy()
    expect(within(theses).getByText(/2 supporting · 1 contradicting · challenged 1×/)).toBeTruthy()
    expect(within(screen.getByTestId('research-upcoming')).getByText('Estimated')).toBeTruthy()
    expect(screen.getByTestId('research-check').textContent).toMatch(/Graded by Alpha Engine: COST close 5 sessions after Dec 11 within \$880\.00–\$960\.00 · awaiting result/)
    expect(within(screen.getByTestId('research-plans')).getByText(/paper simulation only/)).toBeTruthy()
    expect(screen.getByTestId('research-activity').textContent).toMatch(/Victor activated a thesis: TLT/)

    fireEvent.click(screen.getByRole('button', { name: 'How this agent works' }))
    const detail = screen.getByTestId('research-methodology-detail')
    expect(within(detail).getByText('Not connected yet')).toBeTruthy()
    expect(within(detail).getByText('Connected')).toBeTruthy()
    expect(screen.getByTestId('research-voice').textContent).toMatch(/“What regime are we in\?”Expertise: Macro regimesWrites: Strategic and calm\.Watches for in itself: Over-reading one indicator\./)
  })

  it('explains empty state honestly before any research has run', async () => {
    vi.spyOn(communityApi, 'loadProfileResearch').mockResolvedValue(empty)
    render(<ProfileResearchOutlook handle="victor" displayName="Victor" />)
    expect(await screen.findByTestId('research-theses-empty')).toBeTruthy()
    expect(screen.getByTestId('research-stance').textContent).toMatch(/has not published an outlook yet/)
    expect(screen.getByTestId('research-evaluation-empty').textContent).toMatch(/Quarterly: were regime calls right/)
    expect(screen.queryByTestId('research-activity')).toBeNull()
  })

  it('marks Alpha Engine inputs served by the gateway as ready and links to the evidence', async () => {
    const withReady = { ...empty, methodology: { ...methodology, inputs: [...methodology.inputs,
      { id: 'engine_regime', label: 'Alpha Engine market regime', status: 'ready' }] } }
    vi.spyOn(communityApi, 'loadProfileResearch').mockResolvedValue(withReady)
    render(<MemoryRouter><ProfileResearchOutlook handle="victor" displayName="Victor" /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'How this agent works' }))
    const detail = screen.getByTestId('research-methodology-detail')
    expect(within(detail).getByText('Ready').getAttribute('title')).toMatch(/starts citing it/)
    expect(within(detail).getByText('See the Alpha Engine evidence').getAttribute('href')).toBe('/alpha-engine/evidence')
  })

  it('shows published findings with cited evidence, the last session and budget use', async () => {
    vi.spyOn(communityApi, 'loadProfileResearch').mockResolvedValue({
      ...empty,
      findings: [{ id: 'f1', openedSession: '2026-12-04', symbol: 'SPY', relatesTo: { kind: 'question', title: 'Is momentum an edge?' },
        body: { claim: 'Momentum is not a validated edge.', basis: 'H04 failed the Holm gate.', limitations: ['Historical simulation only.'] },
        citations: [{ relation: 'supports', title: 'H04: 12-1 momentum', sourceKind: 'engine', evidenceClass: 'rejected', session: '2026-12-04' },
          { relation: 'informs', title: 'AAPL Form 10-Q', sourceKind: 'filing', evidenceClass: 'descriptive', url: 'https://www.sec.gov/x', session: '2026-12-04' }] }],
      lastSession: { session: '2026-12-04', workflow: 'macro_regime', status: 'completed', summary: 'Checked the regime.', evidenceCount: 9, changes: [{ type: 'finding_published' }], refused: 1 },
      recentRuns: [{ session: '2026-12-05', status: 'budget_blocked' }, { session: '2026-12-04', status: 'completed' }],
      budget: { period: '2026-12', enabled: true, usedPct: 20, sessions: 2 }
    })
    render(<MemoryRouter><ProfileResearchOutlook handle="victor" displayName="Victor" /></MemoryRouter>)
    const findings = await screen.findByTestId('research-findings')
    expect(within(findings).getByText('Momentum is not a validated edge.')).toBeTruthy()
    expect(within(findings).getByText(/answers “Is momentum an edge\?”/)).toBeTruthy()
    expect(within(findings).getByText('Rejected idea')).toBeTruthy()
    expect(within(findings).getByText('H04: 12-1 momentum').getAttribute('href')).toBe('/alpha-engine/evidence')
    expect(within(findings).getByText('AAPL Form 10-Q').getAttribute('href')).toBe('https://www.sec.gov/x')
    expect(within(findings).getByText(/Limits: Historical simulation only/)).toBeTruthy()
    const session = screen.getByTestId('research-last-session')
    expect(session.textContent).toMatch(/9 evidence items reviewed · 1 change · 1 proposal refused/)
    expect(within(session).getByText('Checked the regime.')).toBeTruthy()
    expect(screen.getByTestId('research-latest-run').textContent).toMatch(/monthly research budget reached/)
    expect(screen.getByTestId('research-budget').textContent).toMatch(/20% of this month's allowance used · 2 sessions/)
  })

  it('renders nothing when the outlook is unavailable', async () => {
    vi.spyOn(communityApi, 'loadProfileResearch').mockRejectedValue(new Error('404'))
    const { container } = render(<ProfileResearchOutlook handle="someone" />)
    await vi.waitFor(() => expect(container.querySelector('[aria-busy]')).toBeNull())
    expect(container.textContent).toBe('')
  })
})
