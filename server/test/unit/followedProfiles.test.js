import { describe, expect, it } from 'vitest'
import { listFollowedProfiles } from '../../src/services/community/profileViewService.js'

function profile(id, handle) {
  return {
    id,
    ownerUserId: 'usr_1',
    handle,
    displayName: handle,
    profileKind: 'member',
    visibility: 'public',
    status: 'active',
    headline: null,
    methodologyTags: [],
    featuredPortfolioId: null,
    createdAt: new Date('2026-11-01T00:00:00Z')
  }
}

describe('listFollowedProfiles', () => {
  it('returns followed public profiles in follow order', async () => {
    const rows = [profile('prof_b', 'bea'), profile('prof_a', 'ada')]
    const prismaClient = {
      profileFollow: {
        findMany: async () => [{ profileId: 'prof_b' }, { profileId: 'prof_a' }]
      },
      publicProfile: {
        findMany: async ({ where }) => rows.filter(row => where.id.in.includes(row.id))
      },
      schedulePackage: { count: async () => 0 },
      publicResearchPublication: {
        findMany: async () => [],
        count: async () => 0
      }
    }
    prismaClient.profileFollow.count = async ({ where }) => (where.profileId === 'prof_b' ? 2 : 1)

    const listed = await listFollowedProfiles('usr_reader', { prismaClient })
    expect(listed.profiles.map(item => item.handle)).toEqual(['bea', 'ada'])
    expect(listed.profiles[0].followerCount).toBe(2)
  })

  it('returns an empty list when the reader follows nobody', async () => {
    const prismaClient = { profileFollow: { findMany: async () => [] } }
    await expect(listFollowedProfiles('usr_reader', { prismaClient })).resolves.toEqual({ profiles: [] })
  })
})
