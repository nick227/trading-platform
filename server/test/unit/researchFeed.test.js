import { describe, expect, it } from 'vitest'
import { projectPublishedResearch } from '../../src/services/community/profileDomain.js'
import { listCommunityResearchFeed } from '../../src/services/community/researchFeed.js'

describe('projectPublishedResearch', () => {
  it('copies conclusions, revisions, and recorded outcomes without the private question', () => {
    const projected = projectPublishedResearch({
      question: 'Private prompt',
      findings: [
        {
          claim: 'Margins improved',
          assessment: 'supported',
          reasoning: 'Diesel costs fell.',
          observedOutcome: { status: 'met', reason: 'The next close was higher.' }
        }
      ],
      analyticalReview: {
        updatedIds: ['hyp_1'],
        hypotheses: [
          { id: 'hyp_1', statement: 'Costs stay lower', status: 'revised', reason: 'The filing contradicted the first cost path.' },
          { id: 'hyp_2', statement: 'Unchanged', status: 'active', reason: 'No new evidence.' }
        ]
      }
    })
    expect(projected.conclusions).toEqual([
      { claim: 'Margins improved', assessment: 'supported', reasoning: 'Diesel costs fell.' }
    ])
    expect(projected.hypothesisRevisions).toEqual([
      { statement: 'Costs stay lower', status: 'revised', reason: 'The filing contradicted the first cost path.' }
    ])
    expect(projected.outcomes[0].status).toBe('met')
    expect(JSON.stringify(projected)).not.toContain('Private prompt')
  })
})

describe('listCommunityResearchFeed', () => {
  it('includes platform publications and followed profiles, and skips everyone else', async () => {
    const profiles = [
      { id: 'prof_platform', handle: 'momentum-ai', displayName: 'Momentum', profileKind: 'platform_personality', visibility: 'public', status: 'active' },
      { id: 'prof_followed', handle: 'maya', displayName: 'Maya', profileKind: 'member', visibility: 'public', status: 'active' },
      { id: 'prof_other', handle: 'other', displayName: 'Other', profileKind: 'member', visibility: 'public', status: 'active' }
    ]
    const publications = [
      { id: 'pub_platform', profileId: 'prof_platform', sessionDate: '2026-11-20', headline: 'AAPL HOLD', summary: 'Stored thesis', publishedAt: '2026-11-20T20:00:00Z', publicPayload: { findings: [{ summary: 'Stored thesis' }] } },
      { id: 'pub_followed', profileId: 'prof_followed', sessionDate: '2026-11-21', headline: 'Margins', summary: 'Published note', publishedAt: '2026-11-21T20:00:00Z', publicPayload: { conclusions: [{ claim: 'Published note' }] } },
      { id: 'pub_other', profileId: 'prof_other', sessionDate: '2026-11-22', headline: 'Hidden', summary: 'Not followed', publishedAt: '2026-11-22T20:00:00Z', publicPayload: {} }
    ]
    const prismaClient = {
      profileFollow: { findMany: async () => [{ profileId: 'prof_followed' }] },
      publicProfile: {
        findMany: async ({ where }) => profiles.filter(profile => (
          profile.visibility === 'public' && profile.status === 'active' && (
            profile.profileKind === 'platform_personality' || where.OR.some(clause => clause.id?.in?.includes(profile.id))
          )
        ))
      },
      publicResearchPublication: {
        findMany: async ({ where }) => publications.filter(pub => where.profileId.in.includes(pub.profileId))
      }
    }
    const feed = await listCommunityResearchFeed('usr_reader', { prismaClient })
    expect(feed.items.map(item => item.headline).sort()).toEqual(['AAPL HOLD', 'Margins'])
    expect(feed.items.find(item => item.headline === 'Margins').profile.handle).toBe('maya')
  })
})
