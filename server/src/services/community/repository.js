/**
 * Foundational Community, Schedule & Single-Portfolio Allocation Repository (MR 1.1)
 *
 * Enforces:
 * - Multiple PublicProfiles per User (1 primary 'member' + 0..N 'agent' / 'platform_personality').
 * - Opaque references to ResearchPartner, ResearchMandateVersion, ResearchSession, and Portfolio.
 * - Immutable PublishedAgentSnapshot andScheduleVersion records.
 * - Single simulated portfolio per user (DefaultPaperPortfolio -> internal_sim) with independently
 *   tracked ProgramInstallation capital allocations.
 * - Pinned installed schedule versions requiring explicit user approval to upgrade.
 */
import prisma from '../../loaders/prisma.js'
import { toMicros } from '../../domain/money.js'
import {
  normalizePortfolioEnvironment,
  PORTFOLIO_ENVIRONMENTS,
  PORTFOLIO_STATUSES
} from '../accountDomainService.js'
import {
  CommunityConflictError,
  CommunityForbiddenError,
  CommunityNotFoundError,
  CommunityValidationError
} from './errors.js'
import {
  buildPortableAgentSnapshot,
  buildPublicResearchPublication,
  normalizeHandle,
  toPublicPortableAgentBundle,
  validatePublicProfileInput,
  validatePublicProfilePatch
} from './profileDomain.js'
import {
  computeScheduleVersionId,
  INSTALLATION_APPROVAL_MODES,
  normalizeScheduleSlug,
  SCHEDULE_MANIFEST_SCHEMA_VERSION,
  SCHEDULE_VISIBILITIES,
  validateInstallationAgentBindings,
  validateInstallationCustomization,
  validatePositiveCapitalMicros,
  validateScheduleManifest
} from './scheduleManifest.js'

function requireActorId(userId, label = 'Authenticated user') {
  if (typeof userId !== 'string' || !userId.trim() || userId.length > 191) {
    throw new CommunityValidationError(`${label} ID is required`, { field: 'userId' })
  }
  return userId.trim()
}

function requireResourceId(id, field) {
  if (typeof id !== 'string' || !id.trim() || id.length > 191) {
    throw new CommunityValidationError(`Invalid ${field}`, { field })
  }
  return id.trim()
}

function requireExpectedRevision(revision) {
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw new CommunityValidationError('expectedRevision must be a non-negative integer', { field: 'expectedRevision' })
  }
  return revision
}

function requiredText(value, field, maxLen) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maxLen) {
    throw new CommunityValidationError(`Invalid ${field}`, { field })
  }
  return value.trim()
}

function optionalText(value, field, maxLen) {
  if (value === null || value === undefined || value === '') return null
  return requiredText(value, field, maxLen)
}

function mapPrismaUniqueError(err, fallbackMessage) {
  if (err?.code === 'P2002') {
    throw new CommunityConflictError(fallbackMessage, { code: 'UNIQUE_CONSTRAINT_CONFLICT' })
  }
  throw err
}

function portfolioCeilingMicros(portfolio) {
  const totalMicros = toMicros(portfolio?.totalValue ?? 0)
  const cashMicros = toMicros(portfolio?.cashBalance ?? 0)
  return totalMicros >= cashMicros ? totalMicros : cashMicros
}

export function createCommunityRepository(db = prisma, options = {}) {
  const {
    allowResearchPaperStrategyRefs = false,
    registeredAiDefinitions,
    enforcePortfolioCapacity = true
  } = options

  async function verifyManifestExternalReferences(tx, normalizedManifest) {
    for (const slot of normalizedManifest.slots) {
      if (slot.target.refType === 'research_partner_mandate') {
        const snapshot = await tx.publishedAgentSnapshot.findUnique({
          where: { id: slot.target.publishedAgentSnapshotId }
        })
        if (!snapshot) {
          throw new CommunityValidationError(
            `Referenced PublishedAgentSnapshot not found: ${slot.target.publishedAgentSnapshotId}`,
            { code: 'UNKNOWN_PUBLISHED_AGENT_SNAPSHOT', field: `slot.${slot.slotKey}` }
          )
        }
      }
      if (slot.target.refType === 'bot_template' && tx.botTemplate?.findUnique) {
        const tmpl = await tx.botTemplate.findUnique({ where: { id: slot.target.templateId } })
        if (!tmpl) {
          throw new CommunityValidationError(
            `Referenced BotTemplate not found: ${slot.target.templateId}`,
            { code: 'UNKNOWN_BOT_TEMPLATE_REF', field: `slot.${slot.slotKey}` }
          )
        }
      }
    }
  }

  async function resolveUserSimulatedPortfolio(tx, userId) {
    const link = await tx.defaultPaperPortfolio.findUnique({
      where: { userId },
      include: { portfolio: true }
    })
    const portfolio = link?.portfolio
    if (!portfolio) {
      throw new CommunityValidationError(
        'User does not have a default simulated paper portfolio provisioned',
        { code: 'MISSING_DEFAULT_PAPER_PORTFOLIO', field: 'portfolioId' }
      )
    }
    if (normalizePortfolioEnvironment(portfolio) !== PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM) {
      throw new CommunityValidationError(
        'Schedule installations may only bind to an internal_sim portfolio',
        { code: 'NON_SIMULATED_PORTFOLIO_REJECTED', field: 'portfolioId' }
      )
    }
    if (portfolio.status && portfolio.status !== PORTFOLIO_STATUSES.ACTIVE) {
      throw new CommunityValidationError(
        `Simulated portfolio is not active (status: ${portfolio.status})`,
        { code: 'PORTFOLIO_NOT_ACTIVE', field: 'portfolioId' }
      )
    }
    return portfolio
  }

  async function assertPortfolioAllocationFits(tx, portfolio, candidateDeltaMicros, excludeInstallationId = null) {
    if (!enforcePortfolioCapacity || candidateDeltaMicros <= 0n) return
    const existing = await tx.programInstallation.findMany({
      where: {
        portfolioId: portfolio.id,
        status: { in: ['active', 'paused'] },
        ...(excludeInstallationId ? { id: { not: excludeInstallationId } } : {})
      },
      select: { allocatedCapitalMicros: true }
    })
    const committedMicros = existing.reduce((sum, row) => sum + BigInt(row.allocatedCapitalMicros), 0n)
    const ceilingMicros = portfolioCeilingMicros(portfolio)
    if (ceilingMicros > 0n && committedMicros + candidateDeltaMicros > ceilingMicros) {
      throw new CommunityValidationError(
        'Combined program allocations exceed the simulated portfolio capital capacity',
        { code: 'PORTFOLIO_ALLOCATION_EXCEEDED', field: 'allocatedCapital' }
      )
    }
  }

  return {
    async createProfile(actorUserId, input, { actorIsPlatform = false } = {}) {
      const ownerId = requireActorId(actorUserId)
      const validated = validatePublicProfileInput(input, { ownerUserId: ownerId, actorIsPlatform })

      return db.$transaction(async tx => {
        if (validated.researchPartnerId) {
          const partner = await tx.researchPartner.findFirst({
            where: { id: validated.researchPartnerId, userId: ownerId }
          })
          if (!partner || partner.status === 'archived') {
            throw new CommunityNotFoundError('Referenced ResearchPartner was not found for this user', {
              code: 'RESEARCH_PARTNER_NOT_FOUND'
            })
          }
        }
        if (validated.publishedAgentSnapshotId) {
          const snap = await tx.publishedAgentSnapshot.findUnique({
            where: { id: validated.publishedAgentSnapshotId }
          })
          if (!snap || snap.ownerUserId !== ownerId) {
            throw new CommunityNotFoundError('Referenced PublishedAgentSnapshot was not found for this user')
          }
        }
        try {
          return await tx.publicProfile.create({ data: validated })
        } catch (err) {
          mapPrismaUniqueError(err, 'Profile handle, primary member profile, or agent binding already exists')
        }
      })
    },

    async updateProfile(actorUserId, profileId, expectedRevision, rawPatch) {
      const ownerId = requireActorId(actorUserId)
      const id = requireResourceId(profileId, 'profileId')
      const rev = requireExpectedRevision(expectedRevision)

      return db.$transaction(async tx => {
        const existing = await tx.publicProfile.findFirst({
          where: { id, ownerUserId: ownerId, status: 'active' }
        })
        if (!existing) throw new CommunityNotFoundError('Profile not found')
        const patch = validatePublicProfilePatch(rawPatch, existing)

        if (patch.publishedAgentSnapshotId) {
          const snap = await tx.publishedAgentSnapshot.findUnique({
            where: { id: patch.publishedAgentSnapshotId }
          })
          if (!snap || snap.ownerUserId !== ownerId) {
            throw new CommunityNotFoundError('Referenced PublishedAgentSnapshot was not found for this user')
          }
        }

        const updated = await tx.publicProfile.updateMany({
          where: { id, ownerUserId: ownerId, status: 'active', revision: rev },
          data: { ...patch, revision: rev + 1 }
        })
        if (updated.count !== 1) throw new CommunityConflictError('Profile was modified by another request')
        return tx.publicProfile.findUnique({ where: { id } })
      })
    },

    async listProfilesForOwner(ownerUserId) {
      const ownerId = requireActorId(ownerUserId)
      return db.publicProfile.findMany({
        where: { ownerUserId: ownerId, status: 'active' },
        orderBy: { createdAt: 'asc' }
      })
    },

    async getPublicProfileByHandle(rawHandle) {
      const handle = normalizeHandle(rawHandle)
      const profile = await db.publicProfile.findUnique({ where: { handle } })
      if (!profile || profile.status !== 'active' || profile.visibility !== 'public') {
        throw new CommunityNotFoundError('Public profile not found')
      }
      return profile
    },

    /**
     * Follow subscribes strictly to public research updates — never modifies
     * the follower's portfolio, bots, or schedule installations.
     */
    async followProfile(followerUserId, profileId) {
      const followerId = requireActorId(followerUserId, 'Follower')
      const targetProfileId = requireResourceId(profileId, 'profileId')

      return db.$transaction(async tx => {
        const profile = await tx.publicProfile.findUnique({ where: { id: targetProfileId } })
        if (!profile || profile.status !== 'active' || profile.visibility !== 'public') {
          throw new CommunityNotFoundError('Public profile not found')
        }
        if (profile.ownerUserId === followerId) {
          throw new CommunityValidationError('Users cannot follow their own profile', {
            code: 'SELF_FOLLOW_FORBIDDEN',
            field: 'profileId'
          })
        }
        const existing = await tx.profileFollow.findUnique({
          where: { followerUserId_profileId: { followerUserId: followerId, profileId: targetProfileId } }
        })
        if (existing) return existing
        return tx.profileFollow.create({
          data: { followerUserId: followerId, profileId: targetProfileId }
        })
      })
    },

    async unfollowProfile(followerUserId, profileId) {
      const followerId = requireActorId(followerUserId, 'Follower')
      const targetProfileId = requireResourceId(profileId, 'profileId')
      const deleted = await db.profileFollow.deleteMany({
        where: { followerUserId: followerId, profileId: targetProfileId }
      })
      return deleted.count > 0
    },

    /**
     * Seals an immutable, portable PublishedAgentSnapshot from an owned ResearchPartner +
     * AgentConfigurationVersion (when present) + ResearchMandateVersion without exposing
     * private sessions, messages, or drafts. Mandates stay excluded unless includeMandate: true.
     */
    async publishAgentSnapshot(
      ownerUserId,
      {
        partnerId,
        configurationVersionId = null,
        configurationVersionRecord = null,
        mandateVersionId = null,
        mandateVersion,
        includeMandate = false,
        requireConfigurationVersion = false
      } = {}
    ) {
      const ownerId = requireActorId(ownerUserId)
      const pid = requireResourceId(partnerId, 'partnerId')

      return db.$transaction(async tx => {
        const partner = await tx.researchPartner.findFirst({ where: { id: pid, userId: ownerId } })
        if (!partner || partner.status === 'archived') {
          throw new CommunityNotFoundError('ResearchPartner not found')
        }

        let mandateRow
        if (mandateVersionId !== null && mandateVersionId !== undefined) {
          const mvId = requireResourceId(mandateVersionId, 'mandateVersionId')
          mandateRow = tx.researchMandateVersion.findFirst
            ? await tx.researchMandateVersion.findFirst({ where: { id: mvId, partnerId: pid } })
            : await tx.researchMandateVersion.findUnique({ where: { id: mvId } })
          if (mandateRow && mandateRow.partnerId !== pid) {
            throw new CommunityValidationError('Mandate version does not belong to ResearchPartner', {
              code: 'AGENT_VERSION_PARTNER_MISMATCH',
              field: 'mandateVersionId'
            })
          }
        } else {
          const versionNum = mandateVersion === undefined ? partner.currentMandateVersion : mandateVersion
          if (!Number.isSafeInteger(versionNum) || versionNum < 1) {
            throw new CommunityValidationError('Invalid mandateVersion', { field: 'mandateVersion' })
          }
          mandateRow = await tx.researchMandateVersion.findUnique({
            where: { partnerId_version: { partnerId: pid, version: versionNum } }
          })
        }
        if (!mandateRow) {
          throw new CommunityNotFoundError('ResearchMandateVersion not found')
        }

        let configRow = configurationVersionRecord
        if (!configRow && configurationVersionId !== null && configurationVersionId !== undefined) {
          const cfgId = requireResourceId(configurationVersionId, 'configurationVersionId')
          if (!tx.agentConfigurationVersion) {
            throw new CommunityValidationError(
              'AgentConfigurationVersion table is not yet available in this runtime',
              { code: 'AGENT_CONFIGURATION_MODEL_UNAVAILABLE', field: 'configurationVersionId' }
            )
          }
          configRow = await tx.agentConfigurationVersion.findUnique({ where: { id: cfgId } })
          if (!configRow) {
            throw new CommunityNotFoundError('AgentConfigurationVersion not found')
          }
        }

        const built = buildPortableAgentSnapshot({
          ownerUserId: ownerId,
          partnerRecord: partner,
          configurationVersionRecord: configRow,
          mandateVersionRecord: mandateRow,
          includeMandate,
          requireConfigurationVersion
        })

        const existing = await tx.publishedAgentSnapshot.findUnique({ where: { id: built.id } })
        const saved = existing ?? await tx.publishedAgentSnapshot.create({ data: built })
        return {
          snapshot: saved,
          portableBundle: toPublicPortableAgentBundle(saved)
        }
      })
    },

    /**
     * Publishes an immutable public research projection backed by an existing completed
     * ResearchSession or BotEvent researchBundle.
     */
    async publishResearchFinding(ownerUserId, input) {
      const ownerId = requireActorId(ownerUserId)
      const profileId = requireResourceId(input?.profileId, 'profileId')
      const sourceKind = String(input?.sourceKind ?? '').trim()
      const sourceRefId = requireResourceId(input?.sourceRefId, 'sourceRefId')

      return db.$transaction(async tx => {
        const profile = await tx.publicProfile.findFirst({
          where: { id: profileId, ownerUserId: ownerId, status: 'active' }
        })
        if (!profile) throw new CommunityNotFoundError('Profile not found')

        let sourceRecord
        if (sourceKind === 'research_session') {
          const session = await tx.researchSession.findUnique({
            where: { id: sourceRefId },
            include: { partner: { select: { id: true, userId: true } } }
          })
          if (!session || session.partner?.userId !== ownerId) {
            throw new CommunityNotFoundError('Completed ResearchSession not found for owner')
          }
          if (profile.researchPartnerId && session.partnerId !== profile.researchPartnerId) {
            throw new CommunityForbiddenError('ResearchSession belongs to a different ResearchPartner than this profile')
          }
          sourceRecord = session
        } else if (sourceKind === 'bot_research_bundle') {
          const event = await tx.botEvent.findUnique({
            where: { id: sourceRefId },
            include: { bot: { select: { id: true, userId: true } } }
          })
          if (!event || event.bot?.userId !== ownerId) {
            throw new CommunityNotFoundError('BotEvent research cycle not found for owner')
          }
          sourceRecord = event
        } else {
          throw new CommunityValidationError('Unsupported sourceKind', { field: 'sourceKind' })
        }

        const built = buildPublicResearchPublication({
          profile,
          publishedByUserId: ownerId,
          sourceKind,
          sourceRecord,
          sessionDate: input?.sessionDate,
          headline: input?.headline,
          summary: input?.summary,
          packageId: input?.packageId ?? null,
          scheduleVersionId: input?.scheduleVersionId ?? null,
          slotKey: input?.slotKey ?? null,
          publishedAgentSnapshotId: input?.publishedAgentSnapshotId ?? profile.publishedAgentSnapshotId ?? null
        })

        try {
          return await tx.publicResearchPublication.create({ data: built })
        } catch (err) {
          mapPrismaUniqueError(err, 'This research output has already been published to the profile')
        }
      })
    },

    async createSchedulePackage(ownerUserId, input) {
      const ownerId = requireActorId(ownerUserId)
      const profileId = requireResourceId(input?.profileId, 'profileId')
      const slug = normalizeScheduleSlug(input?.slug)
      const title = requiredText(input?.title, 'title', 120)
      const summary = requiredText(input?.summary, 'summary', 600)
      const visibility = input?.visibility === undefined ? 'draft' : String(input.visibility).trim()
      if (!SCHEDULE_VISIBILITIES.includes(visibility)) {
        throw new CommunityValidationError(`visibility must be one of: ${SCHEDULE_VISIBILITIES.join(', ')}`, { field: 'visibility' })
      }
      const changelog = optionalText(input?.changelog, 'changelog', 500)

      const { manifest, manifestHash, defaultCapitalMicros } = validateScheduleManifest(input?.manifest, {
        allowResearchPaperStrategyRefs,
        registeredAiDefinitions
      })

      return db.$transaction(async tx => {
        const profile = await tx.publicProfile.findFirst({
          where: { id: profileId, ownerUserId: ownerId, status: 'active' }
        })
        if (!profile) throw new CommunityNotFoundError('Owner PublicProfile not found')
        if (visibility === 'public' && profile.visibility !== 'public') {
          throw new CommunityValidationError(
            'Cannot publish a public schedule under a private profile',
            { code: 'PRIVATE_PROFILE_BLOCKS_PUBLIC_SCHEDULE', field: 'visibility' }
          )
        }

        await verifyManifestExternalReferences(tx, manifest)

        let pkg
        try {
          pkg = await tx.schedulePackage.create({
            data: {
              ownerUserId: ownerId,
              profileId,
              slug,
              title,
              summary,
              visibility,
              status: 'active',
              currentVersion: 1,
              revision: 0
            }
          })
        } catch (err) {
          mapPrismaUniqueError(err, `Schedule slug "${slug}" already exists on this profile`)
        }

        const versionId = computeScheduleVersionId(pkg.id, 1, manifestHash)
        const version = await tx.scheduleVersion.create({
          data: {
            id: versionId,
            packageId: pkg.id,
            version: 1,
            schemaVersion: SCHEDULE_MANIFEST_SCHEMA_VERSION,
            manifestHash,
            manifest,
            defaultCapitalMicros,
            changelog,
            createdBy: ownerId
          }
        })

        const updatedPkg = await tx.schedulePackage.update({
          where: { id: pkg.id },
          data: { latestVersionId: version.id }
        })

        return { package: updatedPkg, version }
      })
    },

    /**
     * Publishes a new immutable ScheduleVersion via CAS.
     * Never modifies pinnedVersionId on existing ProgramInstallations.
     */
    async publishScheduleVersion(ownerUserId, packageId, expectedRevision, input) {
      const ownerId = requireActorId(ownerUserId)
      const pkgId = requireResourceId(packageId, 'packageId')
      const rev = requireExpectedRevision(expectedRevision)
      const changelog = optionalText(input?.changelog, 'changelog', 500)

      const { manifest, manifestHash, defaultCapitalMicros } = validateScheduleManifest(input?.manifest, {
        allowResearchPaperStrategyRefs,
        registeredAiDefinitions
      })

      return db.$transaction(async tx => {
        const pkg = await tx.schedulePackage.findFirst({
          where: { id: pkgId, ownerUserId: ownerId, status: 'active' },
          include: { profile: true }
        })
        if (!pkg) throw new CommunityNotFoundError('SchedulePackage not found')

        let nextVisibility = pkg.visibility
        if (input?.visibility !== undefined) {
          nextVisibility = String(input.visibility).trim()
          if (!SCHEDULE_VISIBILITIES.includes(nextVisibility)) {
            throw new CommunityValidationError(`visibility must be one of: ${SCHEDULE_VISIBILITIES.join(', ')}`, { field: 'visibility' })
          }
          if (nextVisibility === 'public' && pkg.profile?.visibility !== 'public') {
            throw new CommunityValidationError(
              'Cannot publish a public schedule under a private profile',
              { code: 'PRIVATE_PROFILE_BLOCKS_PUBLIC_SCHEDULE', field: 'visibility' }
            )
          }
        }

        await verifyManifestExternalReferences(tx, manifest)

        const nextVersionNumber = pkg.currentVersion + 1
        const versionId = computeScheduleVersionId(pkg.id, nextVersionNumber, manifestHash)

        const updated = await tx.schedulePackage.updateMany({
          where: { id: pkg.id, ownerUserId: ownerId, status: 'active', revision: rev },
          data: {
            currentVersion: nextVersionNumber,
            latestVersionId: versionId,
            visibility: nextVisibility,
            revision: rev + 1
          }
        })
        if (updated.count !== 1) throw new CommunityConflictError('SchedulePackage was modified concurrently')

        const version = await tx.scheduleVersion.create({
          data: {
            id: versionId,
            packageId: pkg.id,
            version: nextVersionNumber,
            schemaVersion: SCHEDULE_MANIFEST_SCHEMA_VERSION,
            manifestHash,
            manifest,
            defaultCapitalMicros,
            changelog,
            createdBy: ownerId
          }
        })

        const refreshed = await tx.schedulePackage.findUnique({ where: { id: pkg.id } })
        return { package: refreshed, version }
      })
    },

    /**
     * Installs a pinned ScheduleVersion into an independent capital allocation on the user's
     * single default_simulated_paper portfolio.
     */
    async installSchedule(userId, input) {
      const subscriberId = requireActorId(userId)
      const packageId = requireResourceId(input?.packageId, 'packageId')
      const approvalMode = input?.approvalMode === undefined
        ? 'paper_veto_1s'
        : String(input.approvalMode).trim()
      if (!INSTALLATION_APPROVAL_MODES.includes(approvalMode)) {
        throw new CommunityValidationError(
          `approvalMode must be one of: ${INSTALLATION_APPROVAL_MODES.join(', ')}`,
          { field: 'approvalMode' }
        )
      }

      return db.$transaction(async tx => {
        const portfolio = await resolveUserSimulatedPortfolio(tx, subscriberId)
        const pkg = await tx.schedulePackage.findUnique({ where: { id: packageId } })
        if (!pkg || pkg.status !== 'active') {
          throw new CommunityNotFoundError('SchedulePackage not found')
        }
        if (pkg.visibility === 'draft' && pkg.ownerUserId !== subscriberId) {
          throw new CommunityForbiddenError('Draft schedules can only be installed by their owner')
        }

        const targetVersionId = input?.versionId
          ? requireResourceId(input.versionId, 'versionId')
          : pkg.latestVersionId
        if (!targetVersionId) {
          throw new CommunityValidationError('SchedulePackage has no published version', { field: 'versionId' })
        }
        const version = await tx.scheduleVersion.findUnique({ where: { id: targetVersionId } })
        if (!version || version.packageId !== pkg.id) {
          throw new CommunityNotFoundError('ScheduleVersion not found for this package')
        }

        const allocatedCapitalMicros = input?.allocatedCapital === undefined
          ? BigInt(version.defaultCapitalMicros)
          : validatePositiveCapitalMicros(input.allocatedCapital, 'allocatedCapital')

        const { isCustomized, customization } = validateInstallationCustomization(
          input?.customization ?? null,
          version.manifest
        )
        const agentBindings = validateInstallationAgentBindings(
          input?.agentBindings ?? null,
          version.manifest
        )

        await assertPortfolioAllocationFits(tx, portfolio, allocatedCapitalMicros)

        return tx.programInstallation.create({
          data: {
            userId: subscriberId,
            portfolioId: portfolio.id,
            packageId: pkg.id,
            pinnedVersionId: version.id,
            pinnedVersionNumber: version.version,
            isCustomized,
            customization,
            agentBindings,
            approvalMode,
            allocatedCapitalMicros,
            status: 'active',
            versionApprovedAt: new Date(),
            revision: 0
          }
        })
      })
    },

    /**
     * Explicit user approval required to advance a ProgramInstallation's pinnedVersionId.
     */
    async approveScheduleVersionUpgrade(userId, installationId, expectedRevision, { targetVersionId, customization } = {}) {
      const subscriberId = requireActorId(userId)
      const instId = requireResourceId(installationId, 'installationId')
      const rev = requireExpectedRevision(expectedRevision)
      const nextVerId = requireResourceId(targetVersionId, 'targetVersionId')

      return db.$transaction(async tx => {
        const inst = await tx.programInstallation.findFirst({
          where: { id: instId, userId: subscriberId, status: { not: 'archived' } }
        })
        if (!inst) throw new CommunityNotFoundError('ProgramInstallation not found')

        const targetVersion = await tx.scheduleVersion.findUnique({ where: { id: nextVerId } })
        if (!targetVersion || targetVersion.packageId !== inst.packageId) {
          throw new CommunityValidationError('Target ScheduleVersion does not belong to installed package', {
            code: 'MISMATCHED_SCHEDULE_VERSION',
            field: 'targetVersionId'
          })
        }
        if (targetVersion.version <= inst.pinnedVersionNumber) {
          throw new CommunityValidationError(
            `Target version (${targetVersion.version}) must be newer than currently pinned version (${inst.pinnedVersionNumber})`,
            { code: 'NON_FORWARD_VERSION_UPGRADE', field: 'targetVersionId' }
          )
        }

        const effectiveCustomizationRaw = customization === undefined ? inst.customization : customization
        const validatedCust = validateInstallationCustomization(effectiveCustomizationRaw, targetVersion.manifest)

        const updated = await tx.programInstallation.updateMany({
          where: { id: instId, userId: subscriberId, status: { not: 'archived' }, revision: rev },
          data: {
            pinnedVersionId: targetVersion.id,
            pinnedVersionNumber: targetVersion.version,
            isCustomized: validatedCust.isCustomized,
            customization: validatedCust.customization,
            versionApprovedAt: new Date(),
            revision: rev + 1
          }
        })
        if (updated.count !== 1) throw new CommunityConflictError('ProgramInstallation was modified concurrently')
        return tx.programInstallation.findUnique({ where: { id: instId } })
      })
    },

    async updateProgramInstallation(userId, installationId, expectedRevision, patch = {}) {
      const subscriberId = requireActorId(userId)
      const instId = requireResourceId(installationId, 'installationId')
      const rev = requireExpectedRevision(expectedRevision)

      return db.$transaction(async tx => {
        const inst = await tx.programInstallation.findFirst({
          where: { id: instId, userId: subscriberId, status: { not: 'archived' } }
        })
        if (!inst) throw new CommunityNotFoundError('ProgramInstallation not found')

        const portfolio = await resolveUserSimulatedPortfolio(tx, subscriberId)
        const data = {}

        if (patch.allocatedCapital !== undefined) {
          const nextMicros = validatePositiveCapitalMicros(patch.allocatedCapital, 'allocatedCapital')
          const delta = nextMicros - BigInt(inst.allocatedCapitalMicros)
          if (delta > 0n) {
            await assertPortfolioAllocationFits(tx, portfolio, delta, inst.id)
          }
          data.allocatedCapitalMicros = nextMicros
        }

        if (patch.approvalMode !== undefined) {
          const mode = String(patch.approvalMode).trim()
          if (!INSTALLATION_APPROVAL_MODES.includes(mode)) {
            throw new CommunityValidationError(
              `approvalMode must be one of: ${INSTALLATION_APPROVAL_MODES.join(', ')}`,
              { field: 'approvalMode' }
            )
          }
          data.approvalMode = mode
        }

        if (patch.status !== undefined) {
          const nextStatus = String(patch.status).trim()
          if (!['active', 'paused', 'archived'].includes(nextStatus)) {
            throw new CommunityValidationError('status must be one of: active, paused, archived', { field: 'status' })
          }
          data.status = nextStatus
          if (nextStatus === 'archived') data.archivedAt = new Date()
        }

        const updated = await tx.programInstallation.updateMany({
          where: { id: instId, userId: subscriberId, status: { not: 'archived' }, revision: rev },
          data: { ...data, revision: rev + 1 }
        })
        if (updated.count !== 1) throw new CommunityConflictError('ProgramInstallation was modified concurrently')
        return tx.programInstallation.findUnique({ where: { id: instId } })
      })
    },

    async summarizePortfolioProgramAllocations(userId) {
      const subscriberId = requireActorId(userId)
      const portfolio = await resolveUserSimulatedPortfolio(db, subscriberId)
      const installations = await db.programInstallation.findMany({
        where: { userId: subscriberId, portfolioId: portfolio.id, status: { in: ['active', 'paused'] } },
        include: { package: { select: { id: true, title: true, slug: true, currentVersion: true, latestVersionId: true } } },
        orderBy: { createdAt: 'asc' }
      })

      const totalAllocatedMicros = installations.reduce(
        (sum, row) => sum + BigInt(row.allocatedCapitalMicros),
        0n
      )
      const portfolioCapacityMicros = portfolioCeilingMicros(portfolio)
      const unallocatedMicros = portfolioCapacityMicros > totalAllocatedMicros
        ? portfolioCapacityMicros - totalAllocatedMicros
        : 0n

      return {
        portfolioId: portfolio.id,
        environment: PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM,
        portfolioCapacityMicros,
        totalAllocatedMicros,
        unallocatedMicros,
        installations: installations.map(inst => ({
          id: inst.id,
          packageId: inst.packageId,
          packageTitle: inst.package?.title ?? null,
          pinnedVersionId: inst.pinnedVersionId,
          pinnedVersionNumber: inst.pinnedVersionNumber,
          latestVersionNumber: inst.package?.currentVersion ?? inst.pinnedVersionNumber,
          latestVersionId: inst.package?.latestVersionId ?? inst.pinnedVersionId,
          updateAvailable: (inst.package?.currentVersion ?? inst.pinnedVersionNumber) > inst.pinnedVersionNumber,
          isCustomized: inst.isCustomized,
          reusesPublishedResearch: !inst.isCustomized,
          approvalMode: inst.approvalMode,
          allocatedCapitalMicros: BigInt(inst.allocatedCapitalMicros),
          status: inst.status,
          revision: inst.revision
        }))
      }
    }
  }
}
