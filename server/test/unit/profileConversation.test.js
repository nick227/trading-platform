import { describe, expect, it, vi } from 'vitest'
import { createProfileConversationService } from '../../src/services/community/profileConversation.js'

const profile = {
  id: 'prof-1', ownerUserId: 'owner-1', handle: 'evelyn', status: 'active', visibility: 'public',
  publishedAgentSnapshotId: 'pas_abc'
}
const snapshot = {
  id: 'pas_abc', ownerUserId: 'owner-1', sourceResearchPartnerId: 'partner-1',
  sourceConfigurationVersionId: 'cfg-9',
  portableConfig: { schemaVersion: '1', includesMandate: false, includesConfiguration: false },
  schemaVersion: '1', contentHash: 'hash'
}

function service(research) {
  const repo = { getPublicProfileByHandle: vi.fn().mockResolvedValue(profile) }
  const dispatch = {
    openViewerConversation: vi.fn().mockResolvedValue({
      id: 'session-1', question: 'What changed?', status: 'queued', createdAt: '2026-11-29'
    }),
    listViewerConversations: vi.fn().mockResolvedValue([])
  }
  const db = {
    publishedAgentSnapshot: { findUnique: vi.fn().mockResolvedValue(snapshot) },
    agentConfigurationVersion: { findFirst: vi.fn().mockResolvedValue({ id: 'cfg-9', content: { personality: {} } }) },
    publicResearchPublication: { findMany: vi.fn().mockResolvedValue([
      { headline: 'Published note', summary: 'Fuel costs fell in the published note.' }
    ]) }
  }
  return {
    svc: createProfileConversationService({ db, repo, dispatch, research }),
    dispatch, research
  }
}

describe('public profile conversations', () => {
  it('runs the published question and returns the answer', async () => {
    const research = { runPublished: vi.fn().mockResolvedValue({ summary: 'The published note does not settle demand.' }) }
    const { svc, dispatch } = service(research)
    const saved = await svc.start('viewer-1', 'evelyn', 'What changed?')
    expect(saved).toMatchObject({
      id: 'session-1', status: 'completed', paperOnly: true, executesAutomatically: false,
      answer: 'The published note does not settle demand.'
    })
    expect(dispatch.openViewerConversation).toHaveBeenCalledWith({
      ownerUserId: 'owner-1', viewerUserId: 'viewer-1', partnerId: 'partner-1',
      configurationVersionId: 'cfg-9', question: 'What changed?'
    })
    expect(research.runPublished).toHaveBeenCalledWith(expect.objectContaining({
      viewerUserId: 'viewer-1', partnerId: 'partner-1', sessionId: 'session-1',
      publishedMandate: null,
      publications: [expect.objectContaining({ summary: 'Fuel costs fell in the published note.' })]
    }))
  })

  it('keeps the question queued when research AI is disabled', async () => {
    const err = new Error('Research Partner AI is not enabled')
    err.statusCode = 503
    const research = { runPublished: vi.fn().mockRejectedValue(err) }
    const saved = await service(research).svc.start('viewer-1', 'evelyn', 'What changed?')
    expect(saved).toMatchObject({ status: 'queued', answer: null, researchEnabled: false, paperOnly: true })
  })

  it('refuses the profile owner', async () => {
    const research = { runPublished: vi.fn() }
    const { svc, dispatch } = service(research)
    await expect(svc.start('owner-1', 'evelyn', 'What changed?')).rejects.toMatchObject({ statusCode: 403 })
    expect(dispatch.openViewerConversation).not.toHaveBeenCalled()
    expect(research.runPublished).not.toHaveBeenCalled()
  })
})
