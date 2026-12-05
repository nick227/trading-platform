import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Corrections, DebateThread, ExpectationResult } from '../ResearchRecord'
vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const wrap = ui => render(<MemoryRouter>{ui}</MemoryRouter>)

describe('ResearchRecord', () => {
  it('shows a correction with who made it and the corrected text', () => {
    wrap(<Corrections corrections={[{ note: '0.96 is below 1: contango, not backwardation.', correctedText: 'Mild contango.', by: 'tradeloom', session: '2026-12-05' }]} />)
    const el = screen.getByTestId('research-correction')
    expect(el.getAttribute('role')).toBe('note')
    expect(el.textContent).toMatch(/Correction · Dec 5 · by TradeLoom/)
    expect(el.textContent).toMatch(/Corrected: Mild contango\./)
  })
  it('shows a challenge, its argument and each reply with stance and thesis action', () => {
    wrap(<DebateThread thread={{ challengeId: 'c1', challenger: 'marcus', session: '2026-12-04', status: 'open', argument: 'H04 failed.', withdrawIf: 'a forward test passes',
      target: { owner: 'evelyn', title: 'Trend break', symbol: 'SPY' },
      replies: [{ id: 'r1', by: 'evelyn', session: '2026-12-07', stance: 'partially_accept', response: 'Lowered conviction.', thesisAction: 'revised' }] }} names={{ marcus: 'Marcus', evelyn: 'Evelyn' }} />)
    const el = screen.getByTestId('research-debate')
    expect(el.textContent).toMatch(/Marcus challenged Evelyn's thesis “Trend break” \(SPY\)/)
    expect(el.textContent).toMatch(/Partly accepted by Evelyn · Dec 7 · thesis revised/)
  })
  it('labels an Alpha Engine grade apart from a self-review', () => {
    const { rerender } = wrap(<ExpectationResult item={{ id: 'w', title: 'ORCL earnings', eventDate: '2026-12-09', expectation: 'inside $87-$109', grade: { result: 'fail', observedClose: 112.5 } }} />)
    expect(screen.getByTestId('research-expectation').textContent).toMatch(/Missed · graded by Alpha Engine, closed \$112\.50/)
    rerender(<MemoryRouter><ExpectationResult item={{ id: 'w', title: 'CPI', selfReview: 'yes' }} /></MemoryRouter>)
    expect(screen.getByTestId('research-expectation').textContent).toMatch(/Met \(self-reviewed\)/)
  })
})

describe('HorizonOutlook', () => {
  it('shows the stance, what changed, expectations and the previous view', async () => {
    const { HorizonOutlook } = await import('../ResearchRecord')
    wrap(<HorizonOutlook item={{ horizon: 'quarterly', label: 'Quarter ahead', focus: 'x', revisions: 2,
      latest: { openedSession: '2026-12-18', body: { stance: 'Neutral.', coversThrough: '2027-03-19', changeFromPrevious: 'Volatility fell.', expectations: ['SPY inside $640-$700'] } },
      previous: { openedSession: '2026-12-04', body: { stance: 'Defensive.' } } }} />)
    const t = screen.getByTestId('research-horizon').textContent
    expect(t).toMatch(/Quarter ahead · written Dec 18 · covers through Mar 19 · revision 2/)
    expect(t).toMatch(/What changed: Volatility fell\./)
    expect(t).toMatch(/Previously \(Dec 4\): Defensive\./)
  })
})

describe('Investigation', () => {
  it('shows the question, why it was chosen, the hypothesis and the outcome', async () => {
    const { Investigation } = await import('../ResearchRecord')
    wrap(<Investigation session="2026-12-04" item={{ question: 'Does TLT confirm risk-off?', lead: 'challenge', hypothesis: 'TLT rising', conclusion: 'refuted', summary: 'It does not.', nextStep: 'Check spreads.', retrieved: ['TLT regime'] }} />)
    const t = screen.getByTestId('research-investigation').textContent
    expect(t).toMatch(/Investigation · Dec 4 · prompted by a challenge · Hypothesis refuted/)
    expect(t).toMatch(/Hypothesis going in: TLT rising/)
    expect(t).toMatch(/Evidence requested: TLT regime/)
  })
})

describe('collaboration pieces', () => {
  it('describes a relationship and a request with its answer', async () => {
    const { Relationships, PeerRequest } = await import('../ResearchRecord')
    wrap(<><Relationships items={[{ handle: 'victor', name: 'Victor', challengedThem: 0, challengedBy: 1, youAccepted: 1, youRebutted: 0, citedThem: 2, citedBy: 0, requestsTo: 1, requestsFrom: 0 }]} />
      <PeerRequest item={{ questionId: 'q', session: '2026-12-04', from: 'maya', fromName: 'Maya', to: 'victor', toName: 'Victor', status: 'answered', question: 'Do ranges widen?', answer: 'No.' }} /></>)
    expect(screen.getByTestId('research-relationships').textContent).toMatch(/Victor: was challenged 1 time \(accepted 1, rebutted 0\) · builds on 2 findings · asked 1 question/)
    expect(screen.getByTestId('research-request').textContent).toMatch(/Maya asked Victor: “Do ranges widen\?”[\s\S]*Answer by Victor/)
  })
})

describe('Experiment', () => {
  it('shows the pre-registered spec, signed verdict and interpretation', async () => {
    const { Experiment } = await import('../ResearchRecord')
    wrap(<Experiment item={{ session: '2026-12-07', status: 'interpreted', verdict: 'not_supported', hypothesis: 'Reversal ranks volatile names',
      preregistrationHash: 'sha256:abcdef1234567890', spec: { target: 'rank_5s', method: 'ridge', inputs: ['-1 * r5'], dataset: 'pit_v4' },
      result: { metrics: { rank_ic: 0.002 } }, interpretation: 'Dropping this line.' }} />)
    const t = screen.getByTestId('research-experiment').textContent
    expect(t).toMatch(/Commissioned experiment · Not supported/)
    expect(t).toMatch(/Pre-registered \(abcdef1234\): rank_5s via ridge on -1 \* r5 · pit_v4 · screen stage, no holdout/)
    expect(t).toMatch(/Result: rank ic 0\.002/)
    expect(t).toMatch(/Dropping this line\./)
  })
})

describe('SelfEvaluation', () => {
  it('shows the ledger scorecard and the mistakes, gaps and changes', async () => {
    const { SelfEvaluation } = await import('../ResearchRecord')
    wrap(<SelfEvaluation item={{ body: { periodFrom: '2026-11-16', periodTo: '2026-12-04', summary: '1 thesis invalidated.',
      recurringMistakes: ['Expectations without thresholds'], knowledgeGaps: ['CPI reactions'], changes: ['Every expectation gets a number'],
      scorecard: { findings: { published: 3, corrected: 1 }, theses: { invalidated: 1, confirmed: 0 }, expectations: { gradedByAlphaEngine: 2, passed: 1 }, refusals: [{ count: 2 }] } } }} />)
    expect(screen.getByTestId('research-scorecard').textContent).toMatch(/3 findings \(1 corrected\) · 1 theses invalidated, 0 confirmed · 1\/2 expectations passed Alpha Engine grading · 2 proposals refused/)
    const t = screen.getByTestId('research-latest-evaluation').textContent
    expect(t).toMatch(/Recurring mistakes.*Expectations without thresholds/)
    expect(t).toMatch(/Method changes.*Every expectation gets a number/)
  })
})
