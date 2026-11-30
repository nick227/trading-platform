/**
 * Import a published educational research schedule onto the recipient's own agent.
 * Approval is explicit. Customization writes the recipient's installation only.
 */
import prisma from '../../loaders/prisma.js'
import { createCommunityRepository } from './repository.js'
import {
  CommunityConflictError,
  CommunityForbiddenError,
  CommunityNotFoundError,
  CommunityValidationError
} from './errors.js'

function manifestSlots(manifest) {
  return manifest && Array.isArray(manifest.slots) ? manifest.slots : []
}

function educationalManifest(manifest) {
  const slots = manifestSlots(manifest)
  if (!slots.length || slots.some(slot => slot.category !== 'research' || !slot.target || slot.target.refType !== 'research_partner_mandate')) {
    throw new CommunityConflictError(
      'Only a published educational research schedule can be imported. Execution schedules stay unavailable.',
      { code: 'CAPABILITY_UNAVAILABLE' }
    )
  }
  return slots
}

function copySlots(manifest) {
  const slots = manifestSlots(manifest)
  const research = slots.length > 0 && slots.every(slot => slot.category === 'research' && slot.target?.refType === 'research_partner_mandate')
  const runtime = slots.length > 0 && slots.every(slot => slot.category === 'execution' && slot.target?.refType === 'bot_template')
  if (!research && !runtime) {
    throw new CommunityConflictError(
      'This copy cannot be changed.',
      { code: 'CAPABILITY_UNAVAILABLE' }
    )
  }
  return slots
}

async function recipientBinding(db, userId, raw) {
  const partnerId = raw && (raw.partnerId || raw.agentId)
  const partner = partnerId
    ? await db.researchPartner.findFirst({ where: { id: partnerId, userId, status: { not: 'archived' } } })
    : null
  if (!partner || !partner.currentConfigurationVersionId) {
    throw new CommunityForbiddenError('Choose one of your own agents. A published schedule is not copied onto its author.')
  }
  const configurationId = raw.configurationVersionId || partner.currentConfigurationVersionId
  const configuration = await db.agentConfigurationVersion.findFirst({
    where: { id: configurationId, partnerId: partner.id }
  })
  const mandate = raw.mandateVersionId
    ? await db.researchMandateVersion.findFirst({ where: { id: raw.mandateVersionId, partnerId: partner.id } })
    : await db.researchMandateVersion.findUnique({
      where: { partnerId_version: { partnerId: partner.id, version: partner.currentMandateVersion } }
    })
  if (!configuration || !mandate) {
    throw new CommunityValidationError('That configuration does not belong to your agent.', { field: 'agentBindings' })
  }
  return {
    agentId: partner.id,
    configurationVersionId: configuration.id,
    mandateVersionId: mandate.id
  }
}

async function bindingsFor(db, userId, slots, rawBindings) {
  const source = rawBindings && typeof rawBindings === 'object' ? rawBindings : null
  if (!source) throw new CommunityValidationError('Choose your agent for each research activity.', { field: 'agentBindings' })
  const out = {}
  for (const slot of slots) {
    out[slot.slotKey] = await recipientBinding(db, userId, source[slot.slotKey])
  }
  return out
}

export function createScheduleImportService({
  db = prisma,
  repo = createCommunityRepository(db)
} = {}) {
  return {
    async importResearchSchedule(userId, packageId, input = {}) {
      if (input.approved !== true) {
        throw new CommunityValidationError('Importing a schedule needs explicit approval.', { field: 'approved' })
      }
      const pkg = await db.schedulePackage.findUnique({ where: { id: packageId } })
      if (!pkg || pkg.status !== 'active') throw new CommunityNotFoundError('SchedulePackage not found')
      if (pkg.visibility !== 'public' && pkg.ownerUserId !== userId) {
        throw new CommunityForbiddenError('This schedule is not published.')
      }
      const versionId = input.versionId || pkg.latestVersionId
      const version = await db.scheduleVersion.findUnique({ where: { id: versionId } })
      if (!version || version.packageId !== pkg.id) throw new CommunityNotFoundError('ScheduleVersion not found')
      const slots = educationalManifest(version.manifest)
      const existing = await db.programInstallation.findFirst({
        where: { userId, packageId: pkg.id, status: { in: ['active', 'paused'] } }
      })
      if (existing) throw new CommunityConflictError('This schedule is already imported.')
      const agentBindings = await bindingsFor(db, userId, slots, input.agentBindings)
      const installation = await repo.installSchedule(userId, {
        packageId: pkg.id,
        versionId: version.id,
        agentBindings,
        approvalMode: 'require_approval'
      })
      return {
        id: installation.id,
        packageId: pkg.id,
        pinnedVersionId: installation.pinnedVersionId,
        revision: installation.revision,
        paperOnly: true,
        executesAutomatically: false,
        publicationUnchanged: true
      }
    },
    async customizeImportedResearch(userId, packageId, input = {}) {
      if (!Number.isInteger(input.expectedRevision)) {
        throw new CommunityValidationError('expectedRevision is required.', { field: 'expectedRevision' })
      }
      if (input.manifest || input.portableConfig) {
        throw new CommunityForbiddenError('An import cannot change the published schedule.')
      }
      const inst = await db.programInstallation.findFirst({
        where: { userId, packageId, status: { not: 'archived' } }
      })
      if (!inst) throw new CommunityNotFoundError('Imported schedule not found')
      const version = await db.scheduleVersion.findUnique({ where: { id: inst.pinnedVersionId } })
      const slots = copySlots(version.manifest)
      const published = JSON.stringify(version.manifest)
      const disabled = Array.isArray(input.disabledSlotKeys) ? input.disabledSlotKeys : []
      const known = new Set(slots.map(slot => slot.slotKey))
      if (disabled.some(key => !known.has(key)) || (disabled.length > 0 && disabled.length === slots.length)) {
        throw new CommunityValidationError('Choose a research activity that belongs to your imported copy.', { field: 'disabledSlotKeys' })
      }
      const agentBindings = input.agentBindings
        ? await bindingsFor(db, userId, slots, input.agentBindings)
        : inst.agentBindings
      const customization = disabled.length ? { disabledSlotKeys: disabled } : null
      const updated = await db.programInstallation.updateMany({
        where: { id: inst.id, userId, revision: input.expectedRevision, status: { not: 'archived' } },
        data: {
          customization,
          isCustomized: Boolean(customization) || Boolean(input.agentBindings),
          agentBindings,
          revision: input.expectedRevision + 1
        }
      })
      if (updated.count !== 1) throw new CommunityConflictError('Your imported schedule was updated by another request.')
      const after = await db.scheduleVersion.findUnique({ where: { id: inst.pinnedVersionId } })
      if (JSON.stringify(after.manifest) !== published) {
        throw new CommunityForbiddenError('An import cannot change the published schedule.')
      }
      return {
        id: inst.id,
        revision: input.expectedRevision + 1,
        pinnedVersionId: inst.pinnedVersionId,
        publicationUnchanged: true,
        paperOnly: true,
        executesAutomatically: false
      }
    }
  }
}
