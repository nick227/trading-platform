import { describe, expect, it, vi } from 'vitest'
import { createProfileConversationService } from '../../src/services/community/profileConversation.js'

const profile = {
  id: 'prof-1', ownerUserId: 'owner-1', handle: 'evelyn', status: 'active', visibility: 'public',
  publishedAgentSnapshotId: 'pas_abc'
}
const snapshot = {
  id: 'pas_abc', ownerUserId: 'owner-1', sourceResearchPartnerId: 'partner-1',
  sourceConfigurationVersionId: 'cfg-9', portableConfig: { schemaVersion: '1' },
  schemaVersion: '1', contentHash: 'hash'
}

function service() {
  const repo = { getPublicProfileByHandle: vi.fn().mockResolvedValue(profile) }
  const dispatch = {
    openViewerConversation: vi.fn().mockResolvedValue({
      id: 'session-1', question: 'What changed?', status: 'queued', createdAt: '2026-11-29'
    }),
    listViewerConversations: vi.fn().mockResolvedValue([])
  }
  const db = { publishedAgentSnapshot: { findUnique: vi.fn().mockResolvedValue(snapshot) } }
  return { svc: createProfileConversationService({ db, repo, dispatch }), dispatch }
}

describe('public profile conversations', () => {
  it('opens a viewer session on the published configuration', async () => {
    const { svc, dispatch } = service()
    const saved = await svc.start('viewer-1', 'evelyn', 'What changed?')
    expect(saved).toMatchObject({ id: 'session-1', status: 'queued', executesAutomatically: false })
    expect(dispatch.openViewerConversation).toHaveBeenCalledWith({
      ownerUserId: 'owner-1', viewerUserId: 'viewer-1', partnerId: 'partner-1',
      configurationVersionId: 'cfg-9', question: 'What changed?'
    })
  })

  it('refuses the profile owner', async () => {
    const { svc, dispatch } = service()
    await expect(svc.start('owner-1', 'evelyn', 'What changed?')).rejects.toMatchObject({ statusCode: 403 })
    expect(dispatch.openViewerConversation).not.toHaveBeenCalled()
  })
})
