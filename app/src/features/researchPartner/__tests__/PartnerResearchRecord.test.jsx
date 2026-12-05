import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import * as api from '../researchPartnerApi'
import PartnerResearchRecord from '../PartnerResearchRecord'

afterEach(() => vi.restoreAllMocks())

const LEDGER = {
  asOfSession: '2026-12-07', enabled: true,
  sessions: [{ session: '2026-12-04', status: 'completed', summary: 'Checked AAPL against rates.', investigation: { question: 'Do AAPL ranges widen when TLT falls?', lead: 'new_question', conclusion: 'refuted', summary: 'They did not.' } }],
  horizonOutlooks: [], findings: [{ id: 'f1', openedSession: '2026-12-04', symbol: 'AAPL', body: { claim: 'AAPL trades inside its usual range.', limitations: ['No direction.'] } }],
  theses: [{ id: 't1', status: 'investigating', title: 'Falling yields lift AAPL' }], questions: [], upcoming: [{ id: 'w1', title: 'AAPL earnings', eventDate: '2027-01-29', eventDateBasis: 'estimated' }],
  expectations: [], latestEvaluation: null,
  history: { since: '2026-12-04', didNotHold: [], weeks: [{ week: '2026-11-30', events: [{ session: '2026-12-04', type: 'finding', title: 'AAPL range', text: 'Inside.' }] }] }
}

describe('PartnerResearchRecord', () => {
  it('shows the agenda, last investigation and history, and runs a session on request', async () => {
    const getLedger = vi.spyOn(api, 'getPartnerResearchLedger').mockResolvedValue(LEDGER)
    const runIt = vi.spyOn(api, 'runPartnerLedgerSession').mockResolvedValue({ status: 'completed' })
    render(<PartnerResearchRecord partnerId="rp1" />)
    expect((await screen.findByTestId('partner-last-session')).textContent).toMatch(/Last session · Dec 4 · completed[\s\S]*Hypothesis refuted|Do AAPL ranges widen/)
    expect(screen.getByTestId('partner-agenda').textContent).toMatch(/Thesis \[investigating\] Falling yields lift AAPL[\s\S]*Jan 29 \(estimated\) AAPL earnings/)
    expect(screen.getByTestId('research-history').textContent).toMatch(/Published “AAPL range”/)
    fireEvent.click(screen.getByRole('button', { name: "Run today's research session" }))
    await waitFor(() => expect(runIt).toHaveBeenCalledWith('rp1'))
    await waitFor(() => expect(getLedger).toHaveBeenCalledTimes(2))
  })
})
