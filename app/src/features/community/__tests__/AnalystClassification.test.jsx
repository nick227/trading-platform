import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import CommunityCatalog from '../CommunityCatalog'
import PublicProfilePage from '../PublicProfilePage'
import * as communityApi from '../communityApi'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

// Production shape: a platform strategy bot shares the platform profile kind with the analysts.
const strategyProfile = {
  id: 'prof_tpr', handle: 'take-profit-and-rebuy', displayName: 'Take Profit and Rebuy', profileKind: 'platform_personality',
  visibility: 'public', methodologyTags: ['Rules-based', 'long', 'round-trip', 'canary'], broadcasting: true, followerCount: 0, syncedCount: 0,
}
const analyst = { ...strategyProfile, id: 'prof_maya', handle: 'maya', displayName: 'Maya', methodologyTags: ['Evidence-first'] }

afterEach(() => vi.restoreAllMocks())

describe('platform strategy bots are not analysts', () => {
  it('lists only the analysts under Analysts', () => {
    render(<MemoryRouter><CommunityCatalog tab="analysts" profiles={[analyst, strategyProfile]} /></MemoryRouter>)
    expect(screen.getAllByText('Maya').length).toBeGreaterThan(0)
    expect(screen.queryByText('Take Profit and Rebuy')).not.toBeInTheDocument()
  })

  it('gives a strategy bot the standard profile, labelled rules-based, never AI', async () => {
    vi.spyOn(communityApi, 'loadPublicProfile').mockResolvedValue({
      profile: strategyProfile,
      viewerRelationship: { authenticated: false, isOwner: false, isFollowing: false, synced: false },
      capabilities: { follow: { available: true }, personalitySync: { available: true } },
      schedules: [], bots: [], activity: [],
    })
    render(
      <MemoryRouter initialEntries={['/u/take-profit-and-rebuy']}>
        <Routes><Route path="/u/:handle" element={<PublicProfilePage />} /></Routes>
      </MemoryRouter>
    )
    expect(await screen.findByTestId('public-profile-page')).toBeInTheDocument()
    expect(screen.getByTestId('profile-kind-badge')).toHaveTextContent('Rules-based strategy')
    expect(screen.queryByText(/^\s*AI\s*$/)).not.toBeInTheDocument()
    // Sync stays: it is how members mirror a strategy's broadcasts.
    expect(screen.getByTestId('sync-explainer')).toBeInTheDocument()
  })

  it('recognises analysts by the roster, whatever their tags', () => {
    expect(communityApi.isAnalystProfile(analyst)).toBe(true)
    expect(communityApi.isAnalystProfile({ ...analyst, methodologyTags: ['Rules-based'] })).toBe(true)
    expect(communityApi.isAnalystProfile(strategyProfile)).toBe(false)
    expect(communityApi.isAnalystProfile({ ...analyst, profileKind: 'member' })).toBe(false)
  })
})
