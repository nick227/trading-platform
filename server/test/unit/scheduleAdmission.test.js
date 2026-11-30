import { describe, expect, it, vi } from 'vitest'
import { createScheduleAdmissionService } from '../../src/services/community/scheduleAdmission.js'
import { researchSlotDue } from '../../src/services/community/scheduleCadence.js'

const manifest = {
  slots: [
    { slotKey: 'daily', title: 'Daily review', category: 'research', cadence: { kind: 'every_session', windowEt: 'post_close' }, target: { refType: 'research_partner_mandate' } },
    { slotKey: 'wednesday', title: 'Wednesday review', category: 'research', cadence: { kind: 'weekly_day', weekday: 'WED', windowEt: 'post_close' }, target: { refType: 'research_partner_mandate' } },
    { slotKey: 'open', title: 'Open check', category: 'research', cadence: { kind: 'every_session', windowEt: 'market_open' }, target: { refType: 'research_partner_mandate' } }
  ]
}

function harness(installations, sessions = { run: vi.fn().mockResolvedValue({ summary: 'Reviewed.' }) }) {
  const dispatch = {
    admitScheduledResearch: vi.fn().mockResolvedValue({ created: true, session: { id: 'session-1', status: 'queued' } })
  }
  const db = {
    programInstallation: { findMany: vi.fn().mockResolvedValue(installations) },
    scheduleVersion: { findUnique: vi.fn().mockResolvedValue({ id: 'schv-1', manifest }) },
    researchPartner: { findFirst: vi.fn().mockResolvedValue({ id: 'partner-1', userId: 'user-1' }) },
    agentConfigurationVersion: { findFirst: vi.fn().mockResolvedValue({ id: 'cfg-1', partnerId: 'partner-1' }) },
    researchMandateVersion: { findFirst: vi.fn().mockResolvedValue({ id: 'man-1', content: { objective: 'Study grids' } }) },
    researchSession: { findFirst: vi.fn() }
  }
  const service = createScheduleAdmissionService({ db, dispatch, sessions, now: () => new Date('2026-11-25T23:00:00Z') })
  return { service, dispatch, sessions }
}

const installation = {
  id: 'inst-1', userId: 'user-1', status: 'active', pinnedVersionId: 'schv-1', versionApprovedAt: new Date(),
  customization: null,
  agentBindings: {
    daily: { agentId: 'partner-1', configurationVersionId: 'cfg-1', mandateVersionId: 'man-1' },
    wednesday: { agentId: 'partner-1', configurationVersionId: 'cfg-1', mandateVersionId: 'man-1' },
    open: { agentId: 'partner-1', configurationVersionId: 'cfg-1', mandateVersionId: 'man-1' }
  }
}

describe('scheduled research on the fleet clock', () => {
  it('runs a due post-close slot and skips other windows and weekdays', async () => {
    expect(researchSlotDue(manifest.slots[2], '2026-11-25')).toBe(false)
    const { service, dispatch, sessions } = harness([installation])
    const result = await service.admitDue({ sessionDate: '2026-11-24' })
    expect(result.admitted.map(row => row.slotKey)).toEqual(['daily'])
    expect(dispatch.admitScheduledResearch).toHaveBeenCalledTimes(1)
    expect(dispatch.admitScheduledResearch).toHaveBeenCalledWith(expect.objectContaining({
      ownerUserId: 'user-1', installationId: 'inst-1', occurrenceId: '2026-11-24', activityId: 'daily'
    }))
    expect(dispatch.admitScheduledResearch.mock.calls[0][0].viewerUserId).toBeUndefined()
    expect(sessions.run).toHaveBeenCalledTimes(1)
    expect(result.executesAutomatically).toBe(false)
  })

  it('does not call the model again for a session the clock already claimed', async () => {
    const sessions = { run: vi.fn() }
    const { service, dispatch } = harness([installation], sessions)
    dispatch.admitScheduledResearch.mockResolvedValue({
      created: false, session: { id: 'session-1', status: 'completed', report: { summary: 'Already reviewed.' } }
    })
    const result = await service.admitDue({ sessionDate: '2026-11-25' })
    expect(sessions.run).not.toHaveBeenCalled()
    expect(result.admitted.every(row => row.executed === false)).toBe(true)
  })

  it('lets two installations run without sharing one admission', async () => {
    const second = { ...installation, id: 'inst-2', agentBindings: installation.agentBindings }
    const { service, dispatch } = harness([installation, second])
    await service.admitDue({ sessionDate: '2026-11-25' })
    const keys = dispatch.admitScheduledResearch.mock.calls.map(call => call[0].installationId + ':' + call[0].activityId)
    expect(keys).toEqual(['inst-1:daily', 'inst-1:wednesday', 'inst-2:daily', 'inst-2:wednesday'])
  })
})
