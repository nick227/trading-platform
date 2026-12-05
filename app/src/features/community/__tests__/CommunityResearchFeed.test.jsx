import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, within, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
import CommunityResearchFeed from '../CommunityResearchFeed'
import * as communityApi from '../communityApi'

const ITEMS = [
  { id: 'p1', kind: 'finding', sessionDate: '2026-12-04', headline: 'Momentum is not validated', summary: 'Alpha Engine rejected 12-1 momentum.',
    basis: 'H04 failed the Holm gate.', limitations: ['Historical only.'], symbol: 'SPY',
    evidence: [{ title: 'H04: 12-1 momentum', relation: 'supports', evidenceClass: 'rejected', sourceKind: 'engine' }],
    profile: { handle: 'victor', displayName: 'Victor' } },
  { id: 'p2', sessionDate: '2026-12-03', headline: 'NVDA HOLD', summary: 'Older research note.', conclusions: [], profile: { handle: 'maya', displayName: 'Maya' } },
]

describe('CommunityResearchFeed', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks() })
  it('renders findings with evidence classes next to older research notes', async () => {
    vi.spyOn(communityApi, 'loadCommunityResearchFeed').mockResolvedValue({ items: ITEMS })
    render(<MemoryRouter><CommunityResearchFeed /></MemoryRouter>)
    const feed = await screen.findByTestId('community-research-feed')
    const [finding, note] = within(feed).getAllByRole('listitem').filter(li => li.dataset.kind)
    expect(within(finding).getByText('Finding')).toBeTruthy()
    expect(within(finding).getByText('Rejected idea')).toBeTruthy()
    expect(within(finding).getByText('H04: 12-1 momentum').getAttribute('href')).toBe('/alpha-engine/evidence')
    expect(within(note).getByText('Research note')).toBeTruthy()
  })
  it('filters by search and explains the empty state', async () => {
    vi.spyOn(communityApi, 'loadCommunityResearchFeed').mockResolvedValue({ items: ITEMS })
    render(<MemoryRouter><CommunityResearchFeed query="nothing-matches" /></MemoryRouter>)
    expect((await screen.findByTestId('community-research-empty')).textContent).toMatch(/No published research matches/)
  })
})
