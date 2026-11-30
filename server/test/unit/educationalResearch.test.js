import { describe, expect, it } from 'vitest'
import { readOwnerEducationalResearch } from '../../src/services/community/educationalResearch.js'
import { CommunityNotFoundError } from '../../src/services/community/errors.js'

const session = {
  id: 'sess_1',
  viewerUserId: null,
  status: 'completed',
  question: 'Private question',
  completedAt: new Date('2026-11-24T23:30:00Z'),
  report: {
    summary: 'Margins held.',
    findings: [{ claim: 'Diesel costs fell', assessment: 'supported', reasoning: 'The filing showed it.' }],
    messages: [{ content: 'Private thread' }]
  },
  partner: { userId: 'usr_owner', name: 'Ada' }
}

describe('readOwnerEducationalResearch', () => {
  it('returns the completed report and leaves the conversation out', async () => {
    const prismaClient = { researchSession: { findFirst: async () => session } }
    const result = await readOwnerEducationalResearch('usr_owner', 'sess_1', { prismaClient })
    expect(result.summary).toBe('Margins held.')
    expect(result.conclusions[0].claim).toBe('Diesel costs fell')
    expect(result.paperOnly).toBe(true)
    expect(JSON.stringify(result)).not.toContain('Private question')
    expect(JSON.stringify(result)).not.toContain('Private thread')
  })

  it('refuses another reader', async () => {
    const prismaClient = { researchSession: { findFirst: async () => session } }
    await expect(readOwnerEducationalResearch('usr_other', 'sess_1', { prismaClient })).rejects.toBeInstanceOf(CommunityNotFoundError)
  })
})
