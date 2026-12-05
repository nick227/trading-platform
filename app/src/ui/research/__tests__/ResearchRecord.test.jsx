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
