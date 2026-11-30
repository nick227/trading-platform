
import { describe, expect, it, vi } from 'vitest'
import { createResearchPartnerRepository } from '../../src/services/researchPartner/repository.js'
import { configurationFromPreset } from '../../src/services/ai/agentConfiguration.js'

const content = {
  objective: 'Research clean energy infrastructure',
  interests: [], watchlist: [], hypotheses: [],
  preferences: { horizon: 'long', researchDepth: 'standard' }, exclusions: []
}
const partner = { id: 'partner-1', userId: 'user-a', status: 'draft', currentMandateVersion: 1,
  updatedAt: new Date('2026-11-26T00:00:00Z') }
function mockDb() {
  const db = {
    researchPartner: {
      create: vi.fn().mockResolvedValue(partner),
      findFirst: vi.fn().mockResolvedValue(partner),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findMany: vi.fn().mockResolvedValue([partner]),
      update: vi.fn().mockResolvedValue(partner)
    },
    researchMandateVersion: {
      create: vi.fn().mockResolvedValue({ partnerId: partner.id, version: 1, content }),
      findUnique: vi.fn().mockResolvedValue({ partnerId: partner.id, version: 1, content }),
      findMany: vi.fn().mockResolvedValue([])
    },
    agentConfigurationVersion: {
      create: vi.fn().mockResolvedValue({ id: 'cfg-1', partnerId: partner.id, version: 1 }),
      findFirst: vi.fn()
    },
  }
  db.$transaction = vi.fn(fn => fn(db))
  return db
}
describe('RP-02 authenticated research partner repository', () => {
  it('atomically creates a draft with immutable mandate version 1', async () => {
    const db = mockDb()
    const result = await createResearchPartnerRepository(db).create('user-a', { name: 'Energy', mandate: content })
    expect(result.mandate.version).toBe(1)
    expect(db.$transaction).toHaveBeenCalledTimes(1)
    expect(db.researchPartner.create).toHaveBeenCalledWith({
      data: { userId: 'user-a', name: 'Energy', status: 'draft', currentMandateVersion: 1 }
    })
    expect(db.agentConfigurationVersion.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ partnerId: 'partner-1', version: 1, createdBy: 'user-a' })
    })
    expect(db.researchPartner.update).toHaveBeenCalledWith({
      where: { id: 'partner-1' }, data: { currentConfigurationVersionId: 'cfg-1' }
    })
  })
  it('changes personality without writing a new mandate version', async () => {
    const db = mockDb()
    db.researchPartner.findFirst.mockResolvedValue({
      ...partner, currentConfigurationVersionId: 'cfg-1'
    })
    db.agentConfigurationVersion.findFirst.mockResolvedValue({
      id: 'cfg-1', version: 1, content: { sources: ['news'], tools: ['get_research_evidence'] },
      baseConfigurationVersionId: null
    })
    db.agentConfigurationVersion.create.mockResolvedValue({ id: 'cfg-2', version: 2 })
    await createResearchPartnerRepository(db).reviseConfiguration('user-a', 'partner-1', 1, { preset: 'skeptical' })
    expect(db.researchMandateVersion.create).not.toHaveBeenCalled()
    expect(db.researchSession).toBeUndefined()
    expect(db.researchPartner.updateMany).toHaveBeenCalledWith({
      where: { id: 'partner-1', userId: 'user-a', status: { not: 'archived' }, currentConfigurationVersionId: 'cfg-1' },
      data: { currentConfigurationVersionId: 'cfg-2' }
    })
  })
  it('saves one edited variable and leaves conversation rows untouched', async () => {
    const db = mockDb()
    db.researchSession = { deleteMany: vi.fn(), updateMany: vi.fn(), update: vi.fn() }
    const current = configurationFromPreset('skeptical')
    const edited = {
      ...current,
      personality: {
        ...current.personality,
        conversational: { ...current.personality.conversational, verbosity: 'high' }
      }
    }
    db.researchPartner.findFirst.mockResolvedValue({
      ...partner, currentConfigurationVersionId: 'cfg-1', currentMandateVersion: 2
    })
    db.agentConfigurationVersion.findFirst.mockResolvedValue({
      id: 'cfg-1', version: 1, content: current, baseConfigurationVersionId: null
    })
    db.agentConfigurationVersion.create.mockResolvedValue({ id: 'cfg-2', version: 2 })
    await createResearchPartnerRepository(db).reviseConfiguration('user-a', 'partner-1', 1, { configuration: edited })
    const saved = db.agentConfigurationVersion.create.mock.calls[0][0].data.content
    expect(saved.personality.conversational.verbosity).toBe('high')
    expect(saved.personality.analytical.skepticism).toBe('high')
    expect(saved.methodology).toBe('contradiction_seeking')
    expect(db.researchSession.deleteMany).not.toHaveBeenCalled()
    expect(db.researchSession.updateMany).not.toHaveBeenCalled()
    expect(db.researchMandateVersion.create).not.toHaveBeenCalled()
  })
  it('rejects cross-user retrieval and revision by always scoping owner', async () => {
    const db = mockDb()
    db.researchPartner.findFirst.mockResolvedValue(null)
    const repo = createResearchPartnerRepository(db)
    await expect(repo.get('user-b', 'partner-1')).rejects.toMatchObject({ statusCode: 404 })
    await expect(repo.reviseMandate('user-b', 'partner-1', 1, content)).rejects.toMatchObject({ statusCode: 404 })
    expect(db.researchPartner.findFirst).toHaveBeenCalledWith({ where: { id: 'partner-1', userId: 'user-b' } })
  })
  it('uses compare-and-swap for mandate updates and rejects stale versions', async () => {
    const db = mockDb()
    const repo = createResearchPartnerRepository(db)
    await repo.reviseMandate('user-a', 'partner-1', 1, content)
    expect(db.researchPartner.updateMany).toHaveBeenCalledWith({
      where: { id: 'partner-1', userId: 'user-a', status: { not: 'archived' }, currentMandateVersion: 1 },
      data: { currentMandateVersion: 2 }
    })
    db.researchPartner.updateMany.mockResolvedValueOnce({ count: 0 })
    await expect(repo.reviseMandate('user-a', 'partner-1', 1, content)).rejects.toMatchObject({ statusCode: 409 })
  })
  it('soft-archives owned partners', async () => {
    const db = mockDb()
    await createResearchPartnerRepository(db).archive('user-a', 'partner-1')
    expect(db.researchPartner.updateMany).toHaveBeenCalledWith({
      where: { id: 'partner-1', userId: 'user-a', status: { not: 'archived' } },
      data: { status: 'archived', archivedAt: expect.any(Date) }
    })
  })
})
