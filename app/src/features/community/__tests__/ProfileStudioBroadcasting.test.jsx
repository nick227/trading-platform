import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ProfileStudioPage from '../ProfileStudioPage'
import * as communityApi from '../communityApi'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

describe('MR5 ProfileStudioPage explicit reversible broadcasting controls', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('shows reversible broadcasting toggle & inline card control and sends explicit preference updates', async () => {
    const loadSpy = vi.spyOn(communityApi, 'loadCommunityWorkspace').mockResolvedValue({
      profiles: [
        {
          id: 'prof_member_1',
          handle: 'ada',
          displayName: 'Ada',
          profileKind: 'member',
          visibility: 'public',
          headline: 'Systematic equities',
          methodologyTags: ['momentum'],
          featuredPortfolioId: 'port_ada_sim',
          hasFeaturedPortfolio: true,
          broadcasting: false,
          revision: 2,
        },
      ],
      simulatedPortfolio: { id: 'port_ada_sim', name: 'Paper Book', environment: 'internal_sim', status: 'active' },
      completedResearchSessions: [],
    })
    const updateSpy = vi.spyOn(communityApi, 'updateCommunityProfile').mockResolvedValue({ id: 'prof_member_1' })

    render(
      <MemoryRouter>
        <ProfileStudioPage />
      </MemoryRouter>
    )

    await waitFor(() => expect(screen.getByTestId('owned-profile-card')).toBeTruthy())
    expect(screen.getByText('Not broadcasting')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Start broadcasting' })).toBeTruthy()

    const checkbox = screen.getByTestId('studio-broadcast-toggle')
    expect(checkbox.checked).toBe(false)
    expect(checkbox.disabled).toBe(false)

    // Enable broadcasting explicitly via the form and save
    fireEvent.click(checkbox)
    expect(checkbox.checked).toBe(true)
    fireEvent.submit(screen.getByTestId('studio-profile-form'))

    await waitFor(() => expect(updateSpy).toHaveBeenCalledWith('prof_member_1', expect.objectContaining({
      expectedRevision: 2,
      featuredPortfolioId: 'port_ada_sim',
      broadcasting: true,
    })))

    // Inline card button can also toggle broadcasting directly
    loadSpy.mockResolvedValueOnce({
      profiles: [
        {
          id: 'prof_member_1',
          handle: 'ada',
          displayName: 'Ada',
          profileKind: 'member',
          visibility: 'public',
          headline: 'Systematic equities',
          methodologyTags: ['momentum'],
          featuredPortfolioId: 'port_ada_sim',
          hasFeaturedPortfolio: true,
          broadcasting: true,
          revision: 3,
        },
      ],
      simulatedPortfolio: { id: 'port_ada_sim', name: 'Paper Book', environment: 'internal_sim', status: 'active' },
      completedResearchSessions: [],
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start broadcasting' }))
    await waitFor(() => expect(updateSpy).toHaveBeenCalledWith('prof_member_1', {
      expectedRevision: 2,
      broadcasting: true,
    }))
  })
})
