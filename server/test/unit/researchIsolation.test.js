import { describe, expect, it, vi } from 'vitest'
import { createResearchSessionService } from '../../src/services/researchPartner/researchSession.js'

const answer = {
  structured: { summary: 'No verified sources provided', findings: [], uncertainties: [], followUpQuestions: [] },
  usage: { prompt_tokens: 10, completion_tokens: 10 }
}
const governor = {
  enabled: () => true,
  reserve: vi.fn().mockResolvedValue({ id: 'bill-1' }),
  settle: vi.fn().mockResolvedValue({ settled: true })
}
const evidence = async () => ({ records: [], unavailable: [], asOfSession: '2026-11-29', fingerprint: 'empty' })

function baseDb(session) {
  const db = {
    researchPartner: { findFirst: vi.fn().mockResolvedValue({ id: 'p', userId: 'owner' }) },
    researchSession: {
      findFirst: vi.fn().mockResolvedValue(session),
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      update: vi.fn().mockResolvedValue({})
    },
    researchMandateVersion: { findUnique: vi.fn().mockResolvedValue({
      content: { objective: 'PRIVATE OWNER OBJECTIVE', interests: [], watchlist: ['PRIVATE'], hypotheses: [],
        preferences: { horizon: 'medium', researchDepth: 'standard' }, exclusions: [] }
    }) },
    researchMessage: { create: vi.fn(), findMany: vi.fn().mockResolvedValue([]) }
  }
  db.$transaction = vi.fn(fn => fn(db))
  return db
}

describe('owner, viewer, and scheduled research isolation', () => {
  it('keeps owner history on owner sessions', async () => {
    const db = baseDb(null)
    db.researchSession.findFirst.mockImplementation(async ({ where }) => {
      if (where.id === 'parent') {
        return {
          id: 'parent', partnerId: 'p', viewerUserId: 'viewer-x', status: 'completed',
          question: 'secret', report: { summary: 'SECRET SUMMARY' }
        }
      }
      return {
        id: 's', partnerId: 'p', viewerUserId: null, mandateVersion: 2,
        parentSessionId: 'parent', question: 'Study robotics'
      }
    })
    const provider = { completeStructured: vi.fn().mockResolvedValue(answer) }
    await expect(createResearchSessionService({
      db, provider, governor, evidenceCollector: evidence
    }).run('owner', 'p', 's')).rejects.toThrow(/viewer boundary/)
    expect(provider.completeStructured).not.toHaveBeenCalled()
    expect(db.researchSession.findFirst).toHaveBeenCalledWith({
      where: { id: 'parent', partnerId: 'p', viewerUserId: null, status: 'completed' }
    })
  })

  it('answers a viewer from published material and that viewer’s history only', async () => {
    const db = baseDb({
      id: 's', partnerId: 'p', viewerUserId: 'viewer-1', admissionKey: null,
      mandateVersion: 4, question: 'What changed?', configurationVersionId: 'cfg-9'
    })
    db.researchSession.findMany.mockResolvedValue([
      { id: 'mine', partnerId: 'p', viewerUserId: 'viewer-1', question: 'earlier', report: { summary: 'My earlier note' } },
      { id: 'other', partnerId: 'p', viewerUserId: 'viewer-2', question: 'hidden', report: { summary: 'OTHER VIEWER SECRET' } }
    ])
    const provider = { completeStructured: vi.fn().mockResolvedValue(answer) }
    await createResearchSessionService({
      db, provider, governor, evidenceCollector: evidence
    }).runPublished({
      viewerUserId: 'viewer-1', partnerId: 'p', sessionId: 's',
      publishedMandate: null,
      publishedConfiguration: null,
      publications: [{ headline: 'Published note', summary: 'Fuel costs fell in the published note.' }]
    })
    expect(db.researchMandateVersion.findUnique).not.toHaveBeenCalled()
    const prompt = provider.completeStructured.mock.calls[0][0].userPrompt
    expect(prompt).toContain('Fuel costs fell in the published note.')
    expect(prompt).toContain('My earlier note')
    expect(prompt).not.toContain('PRIVATE OWNER OBJECTIVE')
    expect(prompt).not.toContain('OTHER VIEWER SECRET')
    expect(prompt).not.toContain('PRIVATE')
    expect(provider.completeStructured.mock.calls[0][0].systemPrompt).toContain('Never issue buy or sell orders')
    expect(db.researchSession.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { partnerId: 'p', viewerUserId: 'viewer-1', status: 'completed' }
    }))
    expect(governor.reserve).toHaveBeenCalledWith(expect.objectContaining({ userId: 'viewer-1', jobKey: 'rp_session:s' }))
  })

  it('does not let the owner run a viewer session', async () => {
    const db = baseDb(null)
    db.researchSession.findFirst.mockResolvedValue(null)
    const provider = { completeStructured: vi.fn() }
    await expect(createResearchSessionService({
      db, provider, governor, evidenceCollector: evidence
    }).run('owner', 'p', 'viewer-session')).rejects.toMatchObject({ statusCode: 404 })
    expect(provider.completeStructured).not.toHaveBeenCalled()
    expect(db.researchSession.findFirst).toHaveBeenCalledWith({
      where: { id: 'viewer-session', partnerId: 'p', viewerUserId: null }
    })
  })
})
