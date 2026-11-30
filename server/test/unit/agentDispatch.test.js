import { describe, expect, it, vi } from 'vitest'
import { createAgentDispatch } from '../../src/services/researchPartner/agentDispatch.js'

const partner = {
  id: 'partner-1', userId: 'owner-1', status: 'active', currentMandateVersion: 3
}
const mandate = { id: 'man-3', partnerId: 'partner-1', version: 3, content: { objective: 'Study grid suppliers' } }
const configuration = { id: 'cfg-2', partnerId: 'partner-1' }

function db() {
  const store = {
    researchPartner: { findFirst: vi.fn().mockResolvedValue(partner) },
    agentConfigurationVersion: { findFirst: vi.fn().mockResolvedValue(configuration) },
    researchMandateVersion: { findFirst: vi.fn().mockResolvedValue(mandate) },
    researchSession: {
      create: vi.fn().mockResolvedValue({ id: 'session-1', partnerId: 'partner-1', status: 'queued' }),
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null)
    },
    researchMessage: { create: vi.fn().mockResolvedValue({ id: 'message-1' }) }
  }
  store.$transaction = vi.fn(fn => fn(store))
  return store
}

describe('viewer and scheduled research boundaries', () => {
  it('keeps a viewer conversation off the owner scope', async () => {
    const data = db()
    const dispatch = createAgentDispatch(data)
    await dispatch.openViewerConversation({
      ownerUserId: 'owner-1', viewerUserId: 'viewer-a', partnerId: 'partner-1',
      configurationVersionId: 'cfg-2', question: 'What changed in transformer demand?'
    })
    expect(data.researchSession.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ viewerUserId: 'viewer-a', configurationVersionId: 'cfg-2' })
    })
    await dispatch.listViewerConversations('viewer-a', 'partner-1')
    expect(data.researchSession.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { partnerId: 'partner-1', viewerUserId: 'viewer-a' }
    }))
    await expect(dispatch.openViewerConversation({
      ownerUserId: 'owner-1', viewerUserId: 'owner-1', partnerId: 'partner-1',
      configurationVersionId: 'cfg-2', question: 'Use my private notes'
    })).rejects.toMatchObject({ statusCode: 400 })
  })

  it('admits one scheduled research session and reuses it', async () => {
    const data = db()
    const dispatch = createAgentDispatch(data)
    const input = {
      ownerUserId: 'owner-1', installationId: 'install-1', scheduleVersionId: 'sched-4',
      occurrenceId: 'occ-9', activityId: 'research',
      agent: { agentId: 'partner-1', configurationVersionId: 'cfg-2', mandateVersionId: 'man-3' },
      question: 'What changed overnight?'
    }
    const first = await dispatch.admitScheduledResearch(input)
    data.researchSession.findUnique.mockResolvedValue({
      id: 'session-1', partnerId: 'partner-1', viewerUserId: null, status: 'queued'
    })
    const second = await dispatch.admitScheduledResearch(input)
    expect(first.created).toBe(true)
    expect(second.created).toBe(false)
    expect(second.session.id).toBe('session-1')
    expect(data.researchSession.create).toHaveBeenCalledTimes(1)
    expect(data.researchSession.create.mock.calls[0][0].data).toMatchObject({
      status: 'queued', admissionKey: 'install-1:occ-9:research', configurationVersionId: 'cfg-2',
      mandateVersion: 3
    })
  })
})
