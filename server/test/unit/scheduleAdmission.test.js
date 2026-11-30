import { describe, expect, it, vi } from 'vitest'
import { createScheduleAdmissionService } from '../../src/services/community/scheduleAdmission.js'

const partner = {
  id: 'partner-1', userId: 'user-1', currentMandateVersion: 2, currentConfigurationVersionId: 'cfg-2'
}

function db() {
  return {
    researchPartner: { findMany: vi.fn().mockResolvedValue([partner]) },
    agentConfigurationVersion: { findFirst: vi.fn().mockResolvedValue({ id: 'cfg-2', partnerId: 'partner-1' }) },
    researchMandateVersion: { findUnique: vi.fn().mockResolvedValue({
      id: 'man-2', version: 2, content: { objective: 'Study grids' }
    }) },
    researchSession: { findFirst: vi.fn() }
  }
}

describe('schedule research admission', () => {
  it('runs a newly admitted session once and does not place an order', async () => {
    const dispatch = {
      admitScheduledResearch: vi.fn().mockResolvedValue({
        created: true, session: { id: 'session-1', status: 'queued' }
      })
    }
    const sessions = { run: vi.fn().mockResolvedValue({ summary: 'Grid evidence is incomplete.' }) }
    const result = await createScheduleAdmissionService({
      db: db(), dispatch, sessions, now: () => new Date('2026-11-29T18:00:00Z')
    }).admitToday('user-1')
    expect(result).toMatchObject({ executesAutomatically: false, paperOnly: true, researchEnabled: true })
    expect(result.admitted).toEqual([{
      partnerId: 'partner-1', sessionId: 'session-1', created: true,
      status: 'completed', executed: true, answer: 'Grid evidence is incomplete.'
    }])
    expect(sessions.run).toHaveBeenCalledTimes(1)
    expect(sessions.run).toHaveBeenCalledWith('user-1', 'partner-1', 'session-1')
    expect(dispatch.admitScheduledResearch).toHaveBeenCalledWith(expect.objectContaining({
      ownerUserId: 'user-1', occurrenceId: '2026-11-29', activityId: 'partner-1', question: 'Study grids'
    }))
  })

  it('does not call the model again when the admission already completed', async () => {
    const dispatch = {
      admitScheduledResearch: vi.fn().mockResolvedValue({
        created: false,
        session: { id: 'session-1', status: 'completed', report: { summary: 'Already studied.' } }
      })
    }
    const sessions = { run: vi.fn() }
    const result = await createScheduleAdmissionService({
      db: db(), dispatch, sessions, now: () => new Date('2026-11-29T18:00:00Z')
    }).admitToday('user-1')
    expect(sessions.run).not.toHaveBeenCalled()
    expect(result.admitted[0]).toMatchObject({ executed: false, status: 'completed', answer: 'Already studied.' })
  })

  it('leaves the session queued when research AI is disabled', async () => {
    const disabled = new Error('Research Partner AI is not enabled')
    disabled.statusCode = 503
    const dispatch = {
      admitScheduledResearch: vi.fn().mockResolvedValue({
        created: false, session: { id: 'session-1', status: 'queued' }
      })
    }
    const sessions = { run: vi.fn().mockRejectedValue(disabled) }
    const result = await createScheduleAdmissionService({
      db: db(), dispatch, sessions, now: () => new Date('2026-11-29T18:00:00Z')
    }).admitToday('user-1')
    expect(sessions.run).toHaveBeenCalledTimes(1)
    expect(result.researchEnabled).toBe(false)
    expect(result.admitted[0]).toMatchObject({ status: 'queued', executed: false, answer: null })
  })
})
