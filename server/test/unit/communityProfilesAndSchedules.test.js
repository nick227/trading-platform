import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MICROS_SCALE } from '../../src/domain/money.js'
import { defaultMandate } from '../../src/services/researchPartner/mandate.js'
import { configurationFromPreset } from '../../src/services/ai/agentConfiguration.js'
import { buildResearchBundle } from '../../src/services/ai/researchBundle.js'
import {
  AI_STOCK_TRADER_AGENT_VERSION,
  AI_STOCK_TRADER_STRATEGY_ID
} from '../../src/services/ai/strategies/aiStockTraderStrategy.js'
import {
  buildPortableAgentSnapshot,
  buildPublicResearchPublication,
  buildViewerScopedConverseContext,
  CommunityConflictError,
  CommunityForbiddenError,
  CommunityValidationError,
  createCommunityRepository,
  toPublicPortableAgentBundle,
  validateAgentReference,
  validatePublicProfileInput,
  validateScheduleManifest
} from '../../src/services/community/index.js'

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))
const schemaText = readFileSync(join(repoRoot, 'server/prisma/schema.prisma'), 'utf8')
const migrationText = readFileSync(
  join(repoRoot, 'server/prisma/migrations/20261130060000_foundational_profiles_and_schedules/migration.sql'),
  'utf8'
)

/**
 * Deterministic in-memory mock DB mirroring Prisma transactional semantics for MR 1.1 tables.
 */
function createInMemoryCommunityDb({
  portfolios = [],
  defaultPaperLinks = [],
  partners = [],
  mandateVersions = [],
  researchSessions = [],
  botEvents = [],
  botTemplates = [{ id: 'tmpl_dca_accumulator' }, { id: 'tmpl_spy_trend_filter' }]
} = {}) {
  let seq = 1
  const nextId = prefix => `${prefix}_${seq++}`

  const state = {
    portfolios: new Map(portfolios.map(p => [p.id, { ...p }])),
    defaultPaperLinks: new Map(defaultPaperLinks.map(l => [l.userId, { ...l }])),
    partners: new Map(partners.map(p => [p.id, { ...p }])),
    mandateVersions: new Map(mandateVersions.map(m => [`${m.partnerId}:${m.version}`, { ...m }])),
    researchSessions: new Map(researchSessions.map(s => [s.id, { ...s }])),
    botEvents: new Map(botEvents.map(e => [e.id, { ...e }])),
    botTemplates: new Map(botTemplates.map(t => [t.id, { ...t }])),
    profiles: new Map(),
    follows: new Map(),
    snapshots: new Map(),
    publications: new Map(),
    packages: new Map(),
    versions: new Map(),
    installations: new Map()
  }

  const p2002 = () => Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })

  const client = {
    _state: state,
    async $transaction(fn) {
      return fn(client)
    },
    botTemplate: {
      async findUnique({ where }) {
        return state.botTemplates.get(where.id) ?? null
      }
    },
    defaultPaperPortfolio: {
      async findUnique({ where, include }) {
        const link = state.defaultPaperLinks.get(where.userId)
        if (!link) return null
        return {
          ...link,
          ...(include?.portfolio ? { portfolio: state.portfolios.get(link.portfolioId) ?? null } : {})
        }
      }
    },
    researchPartner: {
      async findFirst({ where }) {
        for (const p of state.partners.values()) {
          if (where.id && p.id !== where.id) continue
          if (where.userId && p.userId !== where.userId) continue
          return { ...p }
        }
        return null
      }
    },
    researchMandateVersion: {
      async findUnique({ where }) {
        if (where.id) {
          for (const row of state.mandateVersions.values()) {
            if (row.id === where.id) return { ...row }
          }
          return null
        }
        const key = `${where.partnerId_version.partnerId}:${where.partnerId_version.version}`
        return state.mandateVersions.get(key) ?? null
      },
      async findFirst({ where }) {
        for (const row of state.mandateVersions.values()) {
          if (where.id && row.id !== where.id) continue
          if (where.partnerId && row.partnerId !== where.partnerId) continue
          return { ...row }
        }
        return null
      }
    },
    researchSession: {
      async findUnique({ where, include }) {
        const s = state.researchSessions.get(where.id)
        if (!s) return null
        return {
          ...s,
          ...(include?.partner ? { partner: state.partners.get(s.partnerId) ?? null } : {})
        }
      }
    },
    botEvent: {
      async findUnique({ where }) {
        return state.botEvents.get(where.id) ?? null
      }
    },
    publicProfile: {
      async create({ data }) {
        for (const existing of state.profiles.values()) {
          if (existing.handle === data.handle) throw p2002()
          if (data.primaryOwnerKey && existing.primaryOwnerKey === data.primaryOwnerKey) throw p2002()
          if (data.researchPartnerId && existing.researchPartnerId === data.researchPartnerId) throw p2002()
        }
        const now = new Date()
        const row = {
          id: data.id ?? nextId('prof'),
          status: 'active',
          revision: 0,
          createdAt: now,
          updatedAt: now,
          archivedAt: null,
          ...data
        }
        state.profiles.set(row.id, row)
        return { ...row }
      },
      async findFirst({ where }) {
        for (const row of state.profiles.values()) {
          if (where.id && row.id !== where.id) continue
          if (where.ownerUserId && row.ownerUserId !== where.ownerUserId) continue
          if (where.status && row.status !== where.status) continue
          return { ...row }
        }
        return null
      },
      async findUnique({ where }) {
        if (where.id) return state.profiles.get(where.id) ? { ...state.profiles.get(where.id) } : null
        if (where.handle) {
          for (const row of state.profiles.values()) {
            if (row.handle === where.handle) return { ...row }
          }
        }
        return null
      },
      async findMany({ where }) {
        return [...state.profiles.values()]
          .filter(r => (!where.ownerUserId || r.ownerUserId === where.ownerUserId) && (!where.status || r.status === where.status))
          .map(r => ({ ...r }))
      },
      async updateMany({ where, data }) {
        const row = state.profiles.get(where.id)
        if (!row || row.ownerUserId !== where.ownerUserId || row.status !== where.status || row.revision !== where.revision) {
          return { count: 0 }
        }
        Object.assign(row, data, { updatedAt: new Date() })
        return { count: 1 }
      }
    },
    profileFollow: {
      async findUnique({ where }) {
        const k = `${where.followerUserId_profileId.followerUserId}:${where.followerUserId_profileId.profileId}`
        return state.follows.get(k) ?? null
      },
      async create({ data }) {
        const k = `${data.followerUserId}:${data.profileId}`
        if (state.follows.has(k)) throw p2002()
        const row = { id: nextId('fol'), createdAt: new Date(), ...data }
        state.follows.set(k, row)
        return { ...row }
      },
      async deleteMany({ where }) {
        const k = `${where.followerUserId}:${where.profileId}`
        const existed = state.follows.delete(k)
        return { count: existed ? 1 : 0 }
      }
    },
    publishedAgentSnapshot: {
      async findUnique({ where }) {
        return state.snapshots.get(where.id) ?? null
      },
      async create({ data }) {
        const row = { createdAt: new Date(), ...data }
        state.snapshots.set(row.id, row)
        return { ...row }
      }
    },
    publicResearchPublication: {
      async create({ data }) {
        for (const existing of state.publications.values()) {
          if (
            existing.profileId === data.profileId &&
            existing.sourceKind === data.sourceKind &&
            existing.sourceRefId === data.sourceRefId
          ) {
            throw p2002()
          }
        }
        const row = { id: nextId('pub'), publishedAt: new Date(), ...data }
        state.publications.set(row.id, row)
        return { ...row }
      }
    },
    schedulePackage: {
      async create({ data }) {
        for (const existing of state.packages.values()) {
          if (existing.profileId === data.profileId && existing.slug === data.slug) throw p2002()
        }
        const now = new Date()
        const row = {
          id: nextId('sched'),
          latestVersionId: null,
          createdAt: now,
          updatedAt: now,
          archivedAt: null,
          ...data
        }
        state.packages.set(row.id, row)
        return { ...row }
      },
      async update({ where, data }) {
        const row = state.packages.get(where.id)
        Object.assign(row, data, { updatedAt: new Date() })
        return { ...row }
      },
      async findUnique({ where }) {
        const row = state.packages.get(where.id)
        return row ? { ...row } : null
      },
      async findFirst({ where, include }) {
        const row = state.packages.get(where.id)
        if (!row) return null
        if (where.ownerUserId && row.ownerUserId !== where.ownerUserId) return null
        if (where.status && row.status !== where.status) return null
        return {
          ...row,
          ...(include?.profile ? { profile: state.profiles.get(row.profileId) ?? null } : {})
        }
      },
      async updateMany({ where, data }) {
        const row = state.packages.get(where.id)
        if (!row || row.ownerUserId !== where.ownerUserId || row.status !== where.status || row.revision !== where.revision) {
          return { count: 0 }
        }
        Object.assign(row, data, { updatedAt: new Date() })
        return { count: 1 }
      }
    },
    scheduleVersion: {
      async create({ data }) {
        const row = { createdAt: new Date(), ...data }
        state.versions.set(row.id, row)
        return { ...row }
      },
      async findUnique({ where }) {
        const row = state.versions.get(where.id)
        return row ? { ...row } : null
      }
    },
    programInstallation: {
      async create({ data }) {
        const now = new Date()
        const row = { id: nextId('pinst'), createdAt: now, updatedAt: now, archivedAt: null, ...data }
        state.installations.set(row.id, row)
        return { ...row }
      },
      async findMany({ where, include }) {
        return [...state.installations.values()]
          .filter(r => {
            if (where.userId && r.userId !== where.userId) return false
            if (where.portfolioId && r.portfolioId !== where.portfolioId) return false
            if (where.status?.in && !where.status.in.includes(r.status)) return false
            if (where.id?.not && r.id === where.id.not) return false
            return true
          })
          .map(r => ({
            ...r,
            ...(include?.package ? { package: state.packages.get(r.packageId) ?? null } : {})
          }))
      },
      async findFirst({ where }) {
        const row = state.installations.get(where.id)
        if (!row || row.userId !== where.userId) return null
        if (where.status?.not && row.status === where.status.not) return null
        return { ...row }
      },
      async findUnique({ where }) {
        const row = state.installations.get(where.id)
        return row ? { ...row } : null
      },
      async updateMany({ where, data }) {
        const row = state.installations.get(where.id)
        if (!row || row.userId !== where.userId || row.revision !== where.revision) return { count: 0 }
        if (where.status?.not && row.status === where.status.not) return { count: 0 }
        Object.assign(row, data, { updatedAt: new Date() })
        return { count: 1 }
      }
    }
  }

  return client
}

describe('MR 1.1 — Schema & Migration Boundaries', () => {
  it('defines foundational profile and schedule tables without introducing an AiAgent table or mutating Bot/Execution', () => {
    const models = [...schemaText.matchAll(/^model\s+(\w+)\s*\{/gm)].map(m => m[1])
    expect(models).toEqual(expect.arrayContaining([
      'PublicProfile',
      'ProfileFollow',
      'PublishedAgentSnapshot',
      'PublicResearchPublication',
      'SchedulePackage',
      'ScheduleVersion',
      'ProgramInstallation'
    ]))
    expect(models).not.toContain('AiAgent')
    expect(models).not.toContain('AiAgentVersion')

    // Ensure migration DDL creates all 7 tables and matches Prisma model names
    for (const table of [
      'PublicProfile',
      'ProfileFollow',
      'PublishedAgentSnapshot',
      'PublicResearchPublication',
      'SchedulePackage',
      'ScheduleVersion',
      'ProgramInstallation'
    ]) {
      expect(migrationText).toContain(`CREATE TABLE \`${table}\``)
    }
    expect(migrationText).not.toMatch(/ALTER TABLE `(Bot|Execution|ResearchPartner)`/)
  })
})

describe('MR 1.1 — Identity & Ownership Model (PublicProfile)', () => {
  it('supports 1 primary member profile plus multiple secondary agent profiles per User, while private agents need no profile', async () => {
    const db = createInMemoryCommunityDb({
      partners: [
        { id: 'rp_public_1', userId: 'usr_alice', name: 'Energy Analyst', status: 'active', currentMandateVersion: 1 },
        { id: 'rp_public_2', userId: 'usr_alice', name: 'Semiconductor Scout', status: 'active', currentMandateVersion: 1 },
        { id: 'rp_private_3', userId: 'usr_alice', name: 'Private Scratchpad', status: 'active', currentMandateVersion: 1 }
      ]
    })
    const repo = createCommunityRepository(db)

    const memberProfile = await repo.createProfile('usr_alice', {
      handle: '@Alice_Invests',
      displayName: 'Alice Mercer',
      profileKind: 'member',
      visibility: 'public',
      headline: 'Systematic macro & quality compounders.',
      methodologyTags: ['Fundamental research', 'Long-term outlook']
    })
    expect(memberProfile.handle).toBe('alice_invests')
    expect(memberProfile.primaryOwnerKey).toBe('usr_alice')

    // Second primary member profile for the same user is rejected
    await expect(
      repo.createProfile('usr_alice', {
        handle: 'alice_second',
        displayName: 'Alice Alt',
        profileKind: 'member'
      })
    ).rejects.toBeInstanceOf(CommunityConflictError)

    // Multiple showcased agent profiles under the same User succeed via opaque ResearchPartner IDs
    const agent1 = await repo.createProfile('usr_alice', {
      handle: 'alice-energy-agent',
      displayName: 'Energy Margin Analyst',
      profileKind: 'agent',
      visibility: 'public',
      researchPartnerId: 'rp_public_1'
    })
    const agent2 = await repo.createProfile('usr_alice', {
      handle: 'alice-semi-scout',
      displayName: 'Semiconductor Scout',
      profileKind: 'agent',
      visibility: 'public',
      researchPartnerId: 'rp_public_2'
    })
    expect(agent1.primaryOwnerKey).toBeNull()
    expect(agent2.primaryOwnerKey).toBeNull()

    const allOwned = await repo.listProfilesForOwner('usr_alice')
    expect(allOwned).toHaveLength(3)
    // rp_private_3 remains completely private without a PublicProfile or User row
    expect(allOwned.map(p => p.researchPartnerId)).not.toContain('rp_private_3')
  })

  it('rejects agent intelligence/prompt configuration on PublicProfile and restricts platform_personality to platform principals', () => {
    for (const forbiddenKey of ['prompt', 'mandate', 'reasoningInstructions', 'model', 'provider', 'tools', 'memory', 'riskPolicyId']) {
      expect(() =>
        validatePublicProfileInput(
          {
            handle: 'clean-handle',
            displayName: 'Clean Name',
            profileKind: 'member',
            [forbiddenKey]: 'sneaky config'
          },
          { ownerUserId: 'usr_human' }
        )
      ).toThrow(CommunityValidationError)
    }

    expect(() =>
      validatePublicProfileInput(
        { handle: 'portfolio', displayName: 'Reserved', profileKind: 'member' },
        { ownerUserId: 'usr_human' }
      )
    ).toThrow(/reserved/i)

    expect(() =>
      validatePublicProfileInput(
        { handle: 'evelyn', displayName: 'Evelyn', profileKind: 'platform_personality' },
        { ownerUserId: 'usr_human', actorIsPlatform: false }
      )
    ).toThrow(CommunityForbiddenError)

    const evelyn = validatePublicProfileInput(
      {
        handle: '@Evelyn',
        displayName: 'Evelyn',
        profileKind: 'platform_personality',
        visibility: 'public',
        headline: 'Long-term market research and systematic analysis.',
        methodologyTags: ['Fundamental research', 'Long-term outlook', 'Evidence-driven']
      },
      { ownerUserId: 'usr_persona_evelyn' }
    )
    expect(evelyn.handle).toBe('evelyn')
    expect(evelyn.profileKind).toBe('platform_personality')
  })
})

describe('MR 1.1 — Portable Agent Snapshots, Research Output Reuse & Converse Isolation', () => {
  it('seals immutable content-addressed portable snapshots supporting the configuration-version and mandate-version AgentReference contract', async () => {
    const mandate = {
      ...defaultMandate('Investigate operating margin expansion in transportation'),
      watchlist: ['UNP', 'CSX'],
      hypotheses: ['Lower diesel costs expand rail margins']
    }
    const configurationContent = configurationFromPreset('skeptical')

    // Validate AgentReference rejects mutable aliases and numeric version numbers
    expect(() =>
      validateAgentReference({
        agentId: 'rp_secret_internal_id',
        configurationVersionId: 'latest',
        mandateVersionId: 'rmv_2'
      })
    ).toThrow(/immutable record ID/i)
    expect(() =>
      validateAgentReference({
        agentId: 'rp_secret_internal_id',
        configurationVersionId: 'acv_1',
        mandateVersionId: '2'
      })
    ).toThrow(/immutable record ID/i)

    // Reject cross-partner configuration version mismatch
    expect(() =>
      buildPortableAgentSnapshot({
        ownerUserId: 'usr_persona_evelyn',
        partnerRecord: { id: 'rp_secret_internal_id', userId: 'usr_persona_evelyn', name: 'Evelyn', status: 'active' },
        configurationVersionRecord: { id: 'acv_other', partnerId: 'rp_someone_else', content: configurationContent },
        mandateVersionRecord: { id: 'rmv_2', partnerId: 'rp_secret_internal_id', version: 2, content: mandate }
      })
    ).toThrow(/Configuration version does not belong to ResearchPartner/i)

    const db = createInMemoryCommunityDb({
      partners: [
        {
          id: 'rp_secret_internal_id',
          userId: 'usr_persona_evelyn',
          name: 'Evelyn Research Engine',
          status: 'active',
          currentMandateVersion: 2
        }
      ],
      mandateVersions: [
        {
          id: 'rmv_2',
          partnerId: 'rp_secret_internal_id',
          version: 2,
          content: mandate,
          createdBy: 'usr_persona_evelyn'
        }
      ]
    })
    const repo = createCommunityRepository(db)

    // Default (includeMandate: false) pins both configurationVersionId and mandateVersionId while keeping watchlist/hypotheses private!
    const { snapshot: configOnlySnap, portableBundle: configOnlyBundle } = await repo.publishAgentSnapshot('usr_persona_evelyn', {
      partnerId: 'rp_secret_internal_id',
      configurationVersionRecord: {
        id: 'acv_skeptical_v1',
        partnerId: 'rp_secret_internal_id',
        content: configurationContent
      },
      mandateVersionId: 'rmv_2',
      includeMandate: false,
      requireConfigurationVersion: true
    })
    expect(configOnlySnap.sourceConfigurationVersionId).toBe('acv_skeptical_v1')
    expect(configOnlySnap.sourceMandateVersionId).toBe('rmv_2')
    expect(configOnlySnap.includesMandate).toBe(false)
    // Per AGENT_CONFIGURATION_CONTRACT.md, configuration body is NOT copied onto portableConfig by default
    expect(configOnlyBundle.portableConfig.configuration).toBeUndefined()
    expect(configOnlyBundle.portableConfig.hasConfigurationPin).toBe(true)
    expect(configOnlyBundle.portableConfig.mandate).toBeUndefined()
    expect(JSON.stringify(configOnlyBundle)).not.toContain('UNP')
    expect(JSON.stringify(configOnlyBundle)).not.toContain('rp_secret_internal_id')
    expect(JSON.stringify(configOnlyBundle)).not.toContain('acv_skeptical_v1')

    // Explicit includeMandate: true publishes sanitized mandate body
    const { snapshot, portableBundle } = await repo.publishAgentSnapshot('usr_persona_evelyn', {
      partnerId: 'rp_secret_internal_id',
      configurationVersionRecord: {
        id: 'acv_skeptical_v1',
        partnerId: 'rp_secret_internal_id',
        content: configurationContent
      },
      mandateVersionId: 'rmv_2',
      includeMandate: true
    })

    expect(snapshot.id).toMatch(/^pas_[a-f0-9]{28}$/)
    expect(snapshot.id).not.toBe(configOnlySnap.id)
    expect(snapshot.includesMandate).toBe(true)
    expect(portableBundle.portableConfig.mandate.watchlist).toEqual(['UNP', 'CSX'])
    expect(portableBundle).not.toHaveProperty('ownerUserId')
    expect(portableBundle).not.toHaveProperty('sourceResearchPartnerId')
    expect(portableBundle.portableConfig.conversePolicy).toEqual({
      scope: 'viewer_scoped',
      allowPublicMemoryWriteBack: false
    })

    // Idempotent when called again for identical config + mandate opt-in
    const second = await repo.publishAgentSnapshot('usr_persona_evelyn', {
      partnerId: 'rp_secret_internal_id',
      configurationVersionRecord: {
        id: 'acv_skeptical_v1',
        partnerId: 'rp_secret_internal_id',
        content: configurationContent
      },
      mandateVersionId: 'rmv_2',
      includeMandate: true
    })
    expect(second.snapshot.id).toBe(snapshot.id)
  })

  it('reuses completed ResearchSession and BotEvent researchBundle outputs while stripping private messages and enforcing viewer-scoped Converse', async () => {
    const mandate = defaultMandate('Energy & transport margin analysis')
    const snapshot = buildPortableAgentSnapshot({
      ownerUserId: 'usr_persona_evelyn',
      partnerRecord: { id: 'rp_evelyn', userId: 'usr_persona_evelyn', name: 'Evelyn', status: 'active' },
      mandateVersionRecord: { id: 'rmv_1', partnerId: 'rp_evelyn', version: 1, content: mandate },
      includeMandate: true
    })

    const db = createInMemoryCommunityDb({
      partners: [{ id: 'rp_evelyn', userId: 'usr_persona_evelyn', name: 'Evelyn', status: 'active', currentMandateVersion: 1 }],
      mandateVersions: [{ id: 'rmv_1', partnerId: 'rp_evelyn', version: 1, content: mandate }],
      researchSessions: [
        {
          id: 'rs_completed_1',
          partnerId: 'rp_evelyn',
          mandateVersion: 1,
          status: 'completed',
          question: 'Private prompt question text',
          messages: [{ role: 'user', content: 'Private scratch message that must never leak' }],
          report: {
            findings: [{ title: 'Fuel tailwinds', summary: 'Declining diesel costs lifted freight operating margins.' }],
            evidenceReferences: [{ source: 'filings', sourceItemId: '10Q_UNP_2026Q3', asOf: '2026-11-27' }]
          }
        }
      ],
      botEvents: [
        {
          id: 'evt_bundle_1',
          bot: { id: 'bot_evelyn', userId: 'usr_persona_evelyn' },
          metadata: {
            researchBundle: buildResearchBundle({
              definitionId: AI_STOCK_TRADER_STRATEGY_ID,
              definitionVersion: AI_STOCK_TRADER_AGENT_VERSION,
              promptVersion: 'v2',
              provider: 'openai',
              requestedModel: 'gpt-4o-mini',
              snapshot: {
                asOfSession: '2026-11-27',
                fingerprint: 'fp_abc123',
                evidence: { records: [{ sourceId: 'news', id: 'n_1', publishedAt: '2026-11-27' }] }
              },
              decision: { actions: [{ symbol: 'UNP', action: 'BUY' }] }
            })
          }
        }
      ]
    })

    const repo = createCommunityRepository(db)
    await repo.publishAgentSnapshot('usr_persona_evelyn', {
      partnerId: 'rp_evelyn',
      mandateVersion: 1,
      includeMandate: true
    })
    const profile = await repo.createProfile('usr_persona_evelyn', {
      handle: 'evelyn',
      displayName: 'Evelyn',
      profileKind: 'platform_personality',
      visibility: 'public',
      researchPartnerId: 'rp_evelyn',
      publishedAgentSnapshotId: snapshot.id
    })

    const pubFromSession = await repo.publishResearchFinding('usr_persona_evelyn', {
      profileId: profile.id,
      sourceKind: 'research_session',
      sourceRefId: 'rs_completed_1',
      sessionDate: '2026-11-27',
      headline: 'Transportation Margin Investigation',
      summary: 'Examines whether declining energy costs are improving operating margins across transportation.'
    })
    expect(JSON.stringify(pubFromSession.publicPayload)).not.toContain('Private scratch message')
    expect(JSON.stringify(pubFromSession.publicPayload)).not.toContain('Private prompt question text')
    expect(pubFromSession.publicPayload.citedEvidenceRefs).toHaveLength(1)

    const pubFromBundle = await repo.publishResearchFinding('usr_persona_evelyn', {
      profileId: profile.id,
      sourceKind: 'bot_research_bundle',
      sourceRefId: 'evt_bundle_1',
      sessionDate: '2026-11-27',
      headline: 'Systematic Rebalance Assessment',
      summary: 'Post-close portfolio evaluation.'
    })
    expect(pubFromBundle.publicPayload.definitionId).toBe(AI_STOCK_TRADER_STRATEGY_ID)
    expect(pubFromBundle.publicPayload.researchBundleHash).toMatch(/^[a-f0-9]{64}$/)

    // Viewer-scoped Converse context succeeds for another user and forbids public memory write-back
    const converseCtx = buildViewerScopedConverseContext({
      viewerUserId: 'usr_viewer_bob',
      profile,
      publishedSnapshot: snapshot,
      publication: pubFromSession
    })
    expect(converseCtx.viewerUserId).toBe('usr_viewer_bob')
    expect(converseCtx.allowPublicMemoryWriteBack).toBe(false)
    expect(JSON.stringify(converseCtx)).not.toContain('rp_evelyn')

    expect(() =>
      buildViewerScopedConverseContext({
        viewerUserId: 'usr_viewer_bob',
        profile,
        publishedSnapshot: snapshot,
        attemptedWriteBackTargetPartnerId: 'rp_evelyn'
      })
    ).toThrow(CommunityForbiddenError)

    // Incomplete ResearchSessions are rejected
    expect(() =>
      buildPublicResearchPublication({
        profile,
        publishedByUserId: 'usr_persona_evelyn',
        sourceKind: 'research_session',
        sourceRecord: { id: 'rs_queued', status: 'queued', report: null },
        sessionDate: '2026-11-27',
        headline: 'Incomplete',
        summary: 'Should fail'
      })
    ).toThrow(CommunityValidationError)
  })
})

describe('MR 1.1 — Reference-Only Schedule Manifests, Single-Portfolio Allocations & Explicit Version Upgrades', () => {
  const sampleSnapshotId = 'pas_' + 'a'.repeat(28)

  function buildValidEvelynManifest() {
    return {
      recommendedCapital: 5000,
      slots: [
        {
          slotKey: 'market_conditions_daily',
          title: 'Market conditions review',
          category: 'research',
          cadence: { kind: 'every_session', windowEt: 'post_close' },
          target: {
            refType: 'research_partner_mandate',
            publishedAgentSnapshotId: sampleSnapshotId,
            taskKind: 'market_review'
          }
        },
        {
          slotKey: 'company_financials_wed',
          title: 'Company financial analysis',
          category: 'research',
          cadence: { kind: 'weekly_day', weekday: 'WED', windowEt: 'post_close' },
          target: {
            refType: 'research_partner_mandate',
            publishedAgentSnapshotId: sampleSnapshotId,
            taskKind: 'company_financials'
          }
        },
        {
          slotKey: 'weekly_assessment_fri',
          title: 'Weekly research assessment',
          category: 'research',
          cadence: { kind: 'weekly_day', weekday: 'FRI', windowEt: 'post_close' },
          target: {
            refType: 'research_partner_mandate',
            publishedAgentSnapshotId: sampleSnapshotId,
            taskKind: 'weekly_assessment'
          }
        },
        {
          slotKey: 'core_ai_allocation',
          title: 'Systematic AI Stock Trader',
          category: 'execution',
          cadence: { kind: 'every_session', windowEt: 'market_open' },
          allocationWeightBps: 6000,
          target: {
            refType: 'ai_bot_definition',
            definitionId: AI_STOCK_TRADER_STRATEGY_ID,
            definitionVersion: AI_STOCK_TRADER_AGENT_VERSION
          }
        },
        {
          slotKey: 'dca_sleeve',
          title: 'DCA Accumulator Sleeve',
          category: 'execution',
          cadence: { kind: 'monthly_session', sessionOrdinal: 1, windowEt: 'market_open' },
          allocationWeightBps: 4000,
          target: {
            refType: 'bot_template',
            templateId: 'tmpl_dca_accumulator',
            parameterOverrides: { tickers: ['SPY', 'QQQ'] }
          }
        }
      ]
    }
  }

  it('rejects duplicate embedded definitions and gates ResearchPaperStrategyVersion refs until runtime compatibility is verified', () => {
    const valid = validateScheduleManifest(buildValidEvelynManifest())
    expect(valid.manifest.slots).toHaveLength(5)
    expect(valid.defaultCapitalMicros).toBe(5000n * MICROS_SCALE)

    // Rejects embedded prompts/models/rules inside slots
    expect(() =>
      validateScheduleManifest({
        recommendedCapital: 5000,
        slots: [
          {
            slotKey: 'bad_slot',
            title: 'Inline Prompt',
            category: 'execution',
            cadence: { kind: 'every_session', windowEt: 'post_close' },
            allocationWeightBps: 10000,
            target: {
              refType: 'ai_bot_definition',
              definitionId: AI_STOCK_TRADER_STRATEGY_ID,
              definitionVersion: AI_STOCK_TRADER_AGENT_VERSION,
              prompt: 'Buy everything'
            }
          }
        ]
      })
    ).toThrow(/reference existing definitions/i)

    // Gates ResearchPaperStrategyVersion references by default
    const paperStrategyManifest = {
      recommendedCapital: 5000,
      slots: [
        {
          slotKey: 'rp_strategy_slot',
          title: 'Bridged Research Paper Strategy',
          category: 'execution',
          cadence: { kind: 'every_session', windowEt: 'market_open' },
          allocationWeightBps: 10000,
          target: { refType: 'research_paper_strategy', strategyId: 'rps_123', version: 2 }
        }
      ]
    }
    expect(() => validateScheduleManifest(paperStrategyManifest)).toThrow(/disabled until unified paper simulation runtime compatibility is verified/i)
    expect(
      validateScheduleManifest(paperStrategyManifest, { allowResearchPaperStrategyRefs: true }).manifest.slots[0].target
    ).toEqual({ refType: 'research_paper_strategy', strategyId: 'rps_123', version: 2 })
  })

  it('keeps Follow orthogonal, tracks independent allocations on one simulated portfolio, pins versions, and requires explicit upgrade approval', async () => {
    const mandate = defaultMandate('Long-term systematic fundamental research')
    const db = createInMemoryCommunityDb({
      portfolios: [
        {
          id: 'port_sub_sim',
          userId: 'usr_subscriber',
          accountKind: 'default_simulated_paper',
          environment: 'internal_sim',
          status: 'active',
          cashBalance: '10000.00',
          totalValue: '10000.00'
        },
        {
          id: 'port_live_bad',
          userId: 'usr_live_only',
          accountKind: 'brokerage',
          environment: 'alpaca_live',
          status: 'active',
          cashBalance: '50000.00',
          totalValue: '50000.00'
        }
      ],
      defaultPaperLinks: [
        { userId: 'usr_subscriber', portfolioId: 'port_sub_sim' },
        { userId: 'usr_live_only', portfolioId: 'port_live_bad' }
      ],
      partners: [
        { id: 'rp_evelyn', userId: 'usr_persona_evelyn', name: 'Evelyn', status: 'active', currentMandateVersion: 1 }
      ],
      mandateVersions: [
        { id: 'rmv_1', partnerId: 'rp_evelyn', version: 1, content: mandate }
      ]
    })

    const repo = createCommunityRepository(db)
    const { snapshot } = await repo.publishAgentSnapshot('usr_persona_evelyn', {
      partnerId: 'rp_evelyn',
      mandateVersionId: 'rmv_1',
      includeMandate: true
    })
    const profile = await repo.createProfile('usr_persona_evelyn', {
      handle: 'evelyn',
      displayName: 'Evelyn',
      profileKind: 'platform_personality',
      visibility: 'public',
      researchPartnerId: 'rp_evelyn',
      publishedAgentSnapshotId: snapshot.id
    })

    const manifestV1 = buildValidEvelynManifest()
    for (const slot of manifestV1.slots) {
      if (slot.target.refType === 'research_partner_mandate') {
        slot.target.publishedAgentSnapshotId = snapshot.id
      }
    }

    const { package: pkgV1, version: ver1 } = await repo.createSchedulePackage('usr_persona_evelyn', {
      profileId: profile.id,
      slug: 'systematic-research-program',
      title: 'Evelyn Systematic Research',
      summary: 'Daily market review, Wednesday financial analysis, and Friday assessment.',
      visibility: 'public',
      manifest: manifestV1
    })

    const { package: secondPkg } = await repo.createSchedulePackage('usr_persona_evelyn', {
      profileId: profile.id,
      slug: 'defensive-trend-sleeve',
      title: 'Defensive Trend Sleeve',
      summary: 'SPY regime trend filter.',
      visibility: 'public',
      manifest: {
        recommendedCapital: 3000,
        slots: [
          {
            slotKey: 'spy_regime',
            title: 'SPY Trend Filter',
            category: 'execution',
            cadence: { kind: 'every_session', windowEt: 'post_close' },
            allocationWeightBps: 10000,
            target: { refType: 'bot_template', templateId: 'tmpl_spy_trend_filter' }
          }
        ]
      }
    })

    // 1. Follow is strictly orthogonal: creates zero schedule installations
    await repo.followProfile('usr_subscriber', profile.id)
    const beforeSync = await repo.summarizePortfolioProgramAllocations('usr_subscriber')
    expect(beforeSync.installations).toHaveLength(0)
    expect(beforeSync.totalAllocatedMicros).toBe(0n)

    // 2. Non-simulated portfolios are rejected
    await expect(
      repo.installSchedule('usr_live_only', { packageId: pkgV1.id, allocatedCapital: 2000 })
    ).rejects.toThrow(/internal_sim/i)

    // 3. Install two independent programs onto the single simulated portfolio ($4,000 + $3,000 of $10,000)
    const inst1 = await repo.installSchedule('usr_subscriber', {
      packageId: pkgV1.id,
      allocatedCapital: 4000,
      approvalMode: 'paper_veto_1s',
      agentBindings: {
        market_conditions_daily: {
          agentId: 'rp_local_sub_1',
          configurationVersionId: 'acv_local_1',
          mandateVersionId: 'rmv_local_1'
        }
      }
    })
    expect(inst1.agentBindings.market_conditions_daily).toEqual({
      agentId: 'rp_local_sub_1',
      configurationVersionId: 'acv_local_1',
      mandateVersionId: 'rmv_local_1'
    })
    const inst2 = await repo.installSchedule('usr_subscriber', {
      packageId: secondPkg.id,
      allocatedCapital: 3000,
      approvalMode: 'autopilot',
      customization: { tickersOverride: ['QQQ'] }
    })

    expect(inst1.pinnedVersionId).toBe(ver1.id)
    expect(inst1.isCustomized).toBe(false)
    expect(inst2.isCustomized).toBe(true)

    // Over-allocating beyond the $10,000 simulated portfolio ($4k + $3k + $4k = $11k) is rejected
    await expect(
      repo.installSchedule('usr_subscriber', { packageId: secondPkg.id, allocatedCapital: 4000 })
    ).rejects.toThrow(/exceed the simulated portfolio capital capacity/i)

    // 4. Upstream publishes v2 -> existing installation stays pinned on v1 until explicit approval
    const manifestV2 = {
      ...manifestV1,
      slots: manifestV1.slots.filter(s => s.slotKey !== 'dca_sleeve').map(s =>
        s.slotKey === 'core_ai_allocation' ? { ...s, allocationWeightBps: 10000 } : s
      )
    }
    const { version: ver2 } = await repo.publishScheduleVersion('usr_persona_evelyn', pkgV1.id, 0, {
      manifest: manifestV2,
      changelog: 'Consolidate execution weight into AI Stock Trader'
    })
    expect(ver2.version).toBe(2)

    const summaryBeforeUpgrade = await repo.summarizePortfolioProgramAllocations('usr_subscriber')
    expect(summaryBeforeUpgrade.totalAllocatedMicros).toBe(7000n * MICROS_SCALE)
    expect(summaryBeforeUpgrade.unallocatedMicros).toBe(3000n * MICROS_SCALE)

    const tracked1 = summaryBeforeUpgrade.installations.find(i => i.id === inst1.id)
    const tracked2 = summaryBeforeUpgrade.installations.find(i => i.id === inst2.id)
    expect(tracked1.pinnedVersionNumber).toBe(1)
    expect(tracked1.latestVersionNumber).toBe(2)
    expect(tracked1.updateAvailable).toBe(true)
    expect(tracked1.reusesPublishedResearch).toBe(true)
    expect(tracked2.reusesPublishedResearch).toBe(false)

    // 5. Explicit user approval upgrades inst1 from v1 to v2 with CAS protection
    const upgraded = await repo.approveScheduleVersionUpgrade('usr_subscriber', inst1.id, inst1.revision, {
      targetVersionId: ver2.id
    })
    expect(upgraded.pinnedVersionId).toBe(ver2.id)
    expect(upgraded.pinnedVersionNumber).toBe(2)

    // Stale revision fails closed
    await expect(
      repo.approveScheduleVersionUpgrade('usr_subscriber', inst1.id, inst1.revision, {
        targetVersionId: ver2.id
      })
    ).rejects.toThrow()
  })
})
