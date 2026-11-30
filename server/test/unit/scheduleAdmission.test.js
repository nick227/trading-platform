import { describe, expect, it, vi } from 'vitest'
import { createScheduleAdmissionService } from '../../src/services/community/scheduleAdmission.js'

describe('schedule research admission', () => {
  it('queues the current configuration and does not execute it', async () => {
    const db = {
      researchPartner: { findMany: vi.fn().mockResolvedValue([{
        id: 'partner-1', userId: 'user-1', currentMandateVersion: 2, currentConfigurationVersionId: 'cfg-2'
      }]) },
      agentConfigurationVersion: { findFirst: vi.fn().mockResolvedValue({ id: 'cfg-2', partnerId: 'partner-1' }) },
      researchMandateVersion: { findUnique: vi.fn().mockResolvedValue({
        id: 'man-2', version: 2, content: { objective: 'Study grids' }
      }) }
    }
    const dispatch = {
      admitScheduledResearch: vi.fn().mockResolvedValue({
        created: true, session: { id: 'session-1', status: 'queued' }
      })
    }
    const result = await createScheduleAdmissionService({
      db, dispatch, now: () => new Date('2026-11-29T18:00:00Z')
    }).admitToday('user-1')
    expect(result.executesAutomatically).toBe(false)
    expect(result.admitted).toEqual([{
      partnerId: 'partner-1', sessionId: 'session-1', created: true, status: 'queued'
    }])
    expect(dispatch.admitScheduledResearch).toHaveBeenCalledWith(expect.objectContaining({
      ownerUserId: 'user-1',
      occurrenceId: '2026-11-29',
      activityId: 'partner-1',
      question: 'Study grids',
      agent: { agentId: 'partner-1', configurationVersionId: 'cfg-2', mandateVersionId: 'man-2' }
    }))
  })
})
