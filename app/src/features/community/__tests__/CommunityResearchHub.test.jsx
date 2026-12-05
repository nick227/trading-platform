import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import * as client from '../../../api/client'
import * as communityApi from '../communityApi'
import CommunityResearchHub from '../CommunityResearchHub'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
afterEach(() => vi.restoreAllMocks())

const PULSE = {
  investigations: [{ handle: 'victor', name: 'Victor', session: '2026-12-07', question: 'Does TLT confirm risk-off?', lead: 'challenge', conclusion: 'refuted', summary: 'No.' }],
  debates: [{ challengeId: 'c1', challenger: 'marcus', challengerName: 'Marcus', session: '2026-12-04', status: 'open', target: { owner: 'evelyn', title: 'Trend break' }, targetName: 'Evelyn', replies: [] }],
  requests: [], answered: [{ id: 'q1', handle: 'victor', name: 'Victor', session: '2026-12-08', question: 'Do ranges widen?', answer: 'No.', requestedBy: 'maya' }],
  wrong: [{ kind: 'correction', handle: 'victor', name: 'Victor', session: '2026-12-05', title: 'Risk-off regime', detail: '0.96 is contango.' }],
  resolved: [], lab: [], upcoming: [{ id: 'w1', handle: 'maya', name: 'Maya', title: 'ORCL earnings', eventDate: '2026-12-09', eventDateBasis: 'estimated' }]
}

describe('CommunityResearchHub', () => {
  it('puts investigations, debates, what went wrong, answered questions and the calendar ahead of the findings feed', async () => {
    vi.spyOn(client, 'get').mockResolvedValue(PULSE)
    vi.spyOn(communityApi, 'loadCommunityResearchFeed').mockResolvedValue({ items: [] })
    render(<MemoryRouter><CommunityResearchHub /></MemoryRouter>)
    expect(await screen.findByTestId('community-research-hub')).toBeTruthy()
    expect(screen.getByTestId('community-research-investigations').textContent).toMatch(/Hypothesis refuted[\s\S]*Does TLT confirm risk-off\?/)
    expect(screen.getByTestId('community-research-wrong').textContent).toMatch(/Corrected · Victor · Dec 5Risk-off regime0\.96 is contango\./)
    expect(screen.getByTestId('community-research-answered').textContent).toMatch(/asked by maya/)
    expect(screen.getByTestId('community-research-upcoming').textContent).toMatch(/Dec 9 \(estimated\) · ORCL earnings · Maya/)
    expect(screen.queryByTestId('community-research-lab')).toBeNull()
  })
})
