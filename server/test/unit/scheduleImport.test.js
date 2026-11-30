import { describe, expect, it, vi } from 'vitest'
import { createScheduleImportService } from '../../src/services/community/scheduleImport.js'

const manifest = {
  slots: [
    {
      slotKey: 'daily', title: 'Daily review', category: 'research',
      cadence: { kind: 'every_session', windowEt: 'post_close' },
      target: { refType: 'research_partner_mandate', publishedAgentSnapshotId: 'pas_abc', taskKind: 'market_review' }
    },
    {
      slotKey: 'wednesday', title: 'Wednesday review', category: 'research',
      cadence: { kind: 'weekly_day', weekday: 'WED', windowEt: 'post_close' },
      target: { refType: 'research_partner_mandate', publishedAgentSnapshotId: 'pas_abc', taskKind: 'weekly_assessment' }
    }
  ]
}

function db() {
  return {
    schedulePackage: { findUnique: vi.fn().mockResolvedValue({
      id: 'pkg-1', ownerUserId: 'author-1', visibility: 'public', status: 'active', latestVersionId: 'schv-1'
    }) },
    scheduleVersion: { findUnique: vi.fn().mockResolvedValue({ id: 'schv-1', packageId: 'pkg-1', manifest }), update: vi.fn() },
    programInstallation: {
      findFirst: vi.fn().mockResolvedValue(null),
      updateMany: vi.fn().mockResolvedValue({ count: 1 })
    },
    researchPartner: { findFirst: vi.fn().mockImplementation(async ({ where }) => (
      where.userId === 'reader-1' && where.id === 'partner-9'
        ? { id: 'partner-9', userId: 'reader-1', currentConfigurationVersionId: 'cfg-9', currentMandateVersion: 1 }
        : null
    )) },
    agentConfigurationVersion: { findFirst: vi.fn().mockResolvedValue({ id: 'cfg-9', partnerId: 'partner-9' }) },
    researchMandateVersion: {
      findUnique: vi.fn().mockResolvedValue({ id: 'man-9', partnerId: 'partner-9' }),
      findFirst: vi.fn()
    }
  }
}

describe('educational schedule import', () => {
  it('imports onto the recipient agent only after approval', async () => {
    const data = db()
    const repo = { installSchedule: vi.fn().mockResolvedValue({ id: 'inst-1', pinnedVersionId: 'schv-1', revision: 0 }) }
    const saved = await createScheduleImportService({ db: data, repo }).importResearchSchedule('reader-1', 'pkg-1', {
      approved: true,
      agentBindings: {
        daily: { partnerId: 'partner-9' },
        wednesday: { partnerId: 'partner-9' }
      }
    })
    expect(saved.publicationUnchanged).toBe(true)
    expect(saved.executesAutomatically).toBe(false)
    expect(repo.installSchedule).toHaveBeenCalledWith('reader-1', expect.objectContaining({
      packageId: 'pkg-1',
      agentBindings: {
        daily: { agentId: 'partner-9', configurationVersionId: 'cfg-9', mandateVersionId: 'man-9' },
        wednesday: { agentId: 'partner-9', configurationVersionId: 'cfg-9', mandateVersionId: 'man-9' }
      }
    }))
    expect(data.scheduleVersion.update).not.toHaveBeenCalled()
  })

  it('refuses the author agent and an unapproved import', async () => {
    const data = db()
    const repo = { installSchedule: vi.fn() }
    const service = createScheduleImportService({ db: data, repo })
    await expect(service.importResearchSchedule('reader-1', 'pkg-1', {
      agentBindings: { daily: { partnerId: 'partner-9' } }
    })).rejects.toMatchObject({ statusCode: 400 })
    await expect(service.importResearchSchedule('reader-1', 'pkg-1', {
      approved: true,
      agentBindings: { daily: { partnerId: 'author-partner' } }
    })).rejects.toMatchObject({ statusCode: 403 })
    expect(repo.installSchedule).not.toHaveBeenCalled()
  })

  it('customizes the imported copy and leaves the publication in place', async () => {
    const data = db()
    data.programInstallation.findFirst.mockResolvedValue({
      id: 'inst-1', userId: 'reader-1', packageId: 'pkg-1', pinnedVersionId: 'schv-1', revision: 2,
      agentBindings: { daily: { agentId: 'partner-9', configurationVersionId: 'cfg-9', mandateVersionId: 'man-9' } }
    })
    const saved = await createScheduleImportService({ db: data, repo: {} }).customizeImportedResearch('reader-1', 'pkg-1', {
      expectedRevision: 2,
      disabledSlotKeys: ['daily']
    })
    expect(saved.publicationUnchanged).toBe(true)
    expect(data.programInstallation.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'inst-1', userId: 'reader-1', revision: 2, status: { not: 'archived' } },
      data: expect.objectContaining({ customization: { disabledSlotKeys: ['daily'] }, revision: 3 })
    }))
    expect(data.scheduleVersion.update).not.toHaveBeenCalled()
  })
})
