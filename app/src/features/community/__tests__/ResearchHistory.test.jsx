import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import * as communityApi from '../communityApi'
import ResearchHistory from '../profile/ResearchHistory'

afterEach(() => vi.restoreAllMocks())

describe('ResearchHistory', () => {
  it('loads on demand and shows what did not hold up before the week-by-week record', async () => {
    vi.spyOn(communityApi, 'loadProfileResearchHistory').mockResolvedValue({
      since: '2026-11-23',
      didNotHold: [{ session: '2026-12-07', type: 'thesis_invalidated', title: 'Rates fall', text: 'CPI re-accelerated.' }],
      weeks: [{ week: '2026-11-30', events: [{ session: '2026-11-30', type: 'thesis_restated', title: 'Rates fall', text: 'Only if CPI cools.', statementBefore: 'By spring.', conviction: 0.4, convictionBefore: 0.6 }] }]
    })
    render(<ResearchHistory handle="victor" name="Victor" />)
    fireEvent.click(screen.getByRole('button', { name: "How Victor's thinking has changed" }))
    expect((await screen.findByTestId('research-history-did-not-hold')).textContent).toMatch(/Invalidated “Rates fall”CPI re-accelerated\./)
    expect(screen.getByTestId('research-history-week').textContent).toMatch(/Restated “Rates fall” \(conviction 60% → 40%\)Was: By spring\. Now: Only if CPI cools\./)
  })
})
