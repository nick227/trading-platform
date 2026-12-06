/**
 * PublicProfile, Portable Agent Snapshot, Public Research Publication & Converse Isolation Contracts (MR 1.1)
 *
 * Architectural invariants:
 * - PublicProfile supports multiple identities per User (at most 1 primary 'member' profile plus
 *   0..N secondary 'agent' profiles; 'platform_personality' reserved for platform principals).
 * - PublicProfile holds zero agent intelligence, prompt, mandate, model, tool, or memory configuration.
 * - ResearchPartner and ResearchMandateVersion remain the canonical agent infrastructure via opaque IDs.
 * - PublishedAgentSnapshot is immutable, content-addressed, and portable without exposing private
 *   ResearchPartner records, sessions, messages, or conversation drafts.
 * - PublicResearchPublication projects existing completed outputs (ResearchSession.report or
 *   BotEvent.metadata.researchBundle) without exposing private records.
 * - Converse contexts are strictly viewer-scoped and forbid write-back to public agent memory.
 */
import { createHash } from 'node:crypto'
import { validateMandate, validatePartnerName } from '../researchPartner/mandate.js'
import { validateAgentConfiguration } from '../ai/agentConfiguration.js'
import { replayStoredResearchCycle } from '../ai/researchBundle.js'
import { isPlatformUserId } from '../platformFleetService.js'
import { canonicalProfileHandle, LEGACY_PROFILE_HANDLES } from './personalityRoster.js'
import { CommunityForbiddenError, CommunityValidationError } from './errors.js'

export const PROFILE_KINDS = Object.freeze(['platform_personality', 'member', 'agent'])
export const PROFILE_VISIBILITIES = Object.freeze(['private', 'public'])
export const PORTABLE_AGENT_SNAPSHOT_SCHEMA_VERSION = '1.0.0'
export const PUBLIC_RESEARCH_SOURCE_KINDS = Object.freeze(['research_session', 'bot_research_bundle', 'research_ledger_finding'])

export const RESERVED_PROFILE_HANDLES = Object.freeze(new Set([
  'admin', 'api', 'app', 'assets', 'auth', 'alpha-engine', 'ai-stock-trader', 'analysts', 'bots',
  'calendar', 'community', 'converse', 'discover', 'docs', 'featured', 'fleet',
  'following', 'help', 'history', 'home', 'login', 'logout', 'me', 'new', 'ops',
  'opportunities', 'orders', 'personalities', 'platform', 'portfolio', 'pricing',
  'profile', 'profiles', 'public', 'register', 'research', 'research-partners',
  'root', 'schedule', 'schedules', 'search', 'settings', 'signin', 'signup',
  'strategies', 'support', 'sync', 'system', 'tasks', 'templates', 'tradeloom',
  'traders', 'u', 'user', 'users',
  'julian', 'maya', 'evelyn', 'marcus', 'claire', 'adrian', 'victor', 'eleanor',
  'momentum-ai', 'stock-trader-ai', 'trend-hold', 'buy-with-a-stop', 'price-trigger',
  'rise-and-exit', 'alpha-research-follower', 'scheduled-buy'
]))

const FORBIDDEN_AGENT_CONFIG_KEYS = new Set([
  'prompt', 'systemPrompt', 'mandate', 'mandateContent', 'reasoningInstructions',
  'model', 'provider', 'temperature', 'topP', 'tools', 'researchTools',
  'contextModules', 'evidenceSources', 'memory', 'decisionMemory', 'theses',
  'messages', 'transcript', 'riskPolicy', 'riskPolicyId', 'apiKey', 'encryptedApiKey'
])

const ALLOWED_PROFILE_CREATE_KEYS = new Set([
  'handle', 'displayName', 'profileKind', 'visibility', 'headline', 'philosophy',
  'methodologyTags', 'researchPartnerId', 'publishedAgentSnapshotId',
  'featuredScheduleId', 'featuredPortfolioId', 'broadcasting'
])

const ALLOWED_PROFILE_UPDATE_KEYS = new Set([
  'displayName', 'visibility', 'headline', 'philosophy', 'methodologyTags',
  'publishedAgentSnapshotId', 'featuredScheduleId', 'featuredPortfolioId', 'broadcasting'
])

const HANDLE_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{1,38}[a-z0-9])?$/
const SESSION_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const OPAQUE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{1,190}$/
const SNAPSHOT_ID_PATTERN = /^pas_[a-f0-9]{28}$/
const FORBIDDEN_VERSION_ALIASES = new Set(['latest', 'current', 'default', 'head', 'active'])

/**
 * Validates the cross-team AgentReference contract ({ agentId, configurationVersionId, mandateVersionId }).
 * Every identifier must be an immutable database record ID — never a numeric alias or "latest".
 */
export function validateAgentReference(rawRef, { allowUnresolvedConfiguration = false } = {}) {
  const ref = assertRecord(rawRef, 'agentReference')
  for (const key of Object.keys(ref)) {
    if (!['agentId', 'configurationVersionId', 'mandateVersionId'].includes(key)) {
      throw new CommunityValidationError(`Unsupported AgentReference field: ${key}`, { field: `agentReference.${key}` })
    }
  }
  const checkId = (value, field, nullable = false) => {
    if (nullable && (value === null || value === undefined)) return null
    if (typeof value !== 'string' || !OPAQUE_ID_PATTERN.test(value.trim())) {
      throw new CommunityValidationError(`AgentReference.${field} must be an immutable record ID`, {
        code: 'INVALID_AGENT_REFERENCE',
        field: `agentReference.${field}`
      })
    }
    const clean = value.trim()
    if (FORBIDDEN_VERSION_ALIASES.has(clean.toLowerCase()) || /^\d+$/.test(clean)) {
      throw new CommunityValidationError(
        `AgentReference.${field} must be an immutable record ID, not a version number or "${clean}" alias`,
        { code: 'MUTABLE_AGENT_VERSION_ALIAS_FORBIDDEN', field: `agentReference.${field}` }
      )
    }
    return clean
  }

  return freezeDeep({
    agentId: checkId(ref.agentId, 'agentId', false),
    configurationVersionId: checkId(ref.configurationVersionId, 'configurationVersionId', allowUnresolvedConfiguration),
    mandateVersionId: checkId(ref.mandateVersionId, 'mandateVersionId', false)
  })
}

function freezeDeep(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeDeep(child)
    Object.freeze(value)
  }
  return value
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`
}

function assertRecord(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CommunityValidationError(`${label} must be an object`, { field: label })
  }
  return value
}

function assertNoAgentIntelligenceFields(obj, contextLabel) {
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_AGENT_CONFIG_KEYS.has(key)) {
      throw new CommunityValidationError(
        `${contextLabel} must not contain agent intelligence or runtime configuration field "${key}"`,
        { code: 'AGENT_CONFIG_FORBIDDEN_ON_PROFILE', field: key }
      )
    }
  }
}

function assertAllowedKeys(obj, allowed, contextLabel) {
  assertNoAgentIntelligenceFields(obj, contextLabel)
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      throw new CommunityValidationError(`Unsupported ${contextLabel} field: ${key}`, { field: key })
    }
  }
}

function optionalTrimmedText(value, field, maxLen) {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string') {
    throw new CommunityValidationError(`${field} must be a string`, { field })
  }
  const trimmed = value.trim()
  if (!trimmed) return null
  if (trimmed.length > maxLen) {
    throw new CommunityValidationError(`${field} exceeds ${maxLen} characters`, { field })
  }
  return trimmed
}

function requiredTrimmedText(value, field, maxLen) {
  const out = optionalTrimmedText(value, field, maxLen)
  if (!out) {
    throw new CommunityValidationError(`${field} is required`, { field })
  }
  return out
}

function optionalOpaqueId(value, field, pattern = OPAQUE_ID_PATTERN) {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string' || !pattern.test(value.trim())) {
    throw new CommunityValidationError(`Invalid ${field} identifier`, { field })
  }
  return value.trim()
}

export function formatHandle(rawHandle) {
  if (typeof rawHandle !== 'string') {
    throw new CommunityValidationError('Profile handle must be a string', { field: 'handle' })
  }
  const cleaned = rawHandle.trim().replace(/^@/, '').toLowerCase()
  if (!HANDLE_PATTERN.test(cleaned)) {
    throw new CommunityValidationError(
      'Handle must be 3-40 lowercase letters, numbers, hyphens, or underscores',
      { code: 'INVALID_HANDLE', field: 'handle' }
    )
  }
  return cleaned
}

/** A handle a person may register. Platform names and their old URLs are reserved. */
export function normalizeHandle(rawHandle) {
  const cleaned = formatHandle(rawHandle)
  if (RESERVED_PROFILE_HANDLES.has(cleaned)) {
    throw new CommunityValidationError(
      `Handle "${cleaned}" is reserved`,
      { code: 'RESERVED_HANDLE', field: 'handle' }
    )
  }
  return cleaned
}

/** Public lookup. A legacy personality handle resolves to the current one. */
export function lookupHandle(rawHandle) {
  return canonicalProfileHandle(formatHandle(rawHandle))
}

function validateMethodologyTags(rawTags) {
  if (rawTags === undefined || rawTags === null) return []
  if (!Array.isArray(rawTags) || rawTags.length > 8) {
    throw new CommunityValidationError('methodologyTags must be an array of up to 8 tags', { field: 'methodologyTags' })
  }
  const normalized = rawTags.map((tag, idx) => requiredTrimmedText(tag, `methodologyTags[${idx}]`, 48))
  if (new Set(normalized.map(t => t.toLowerCase())).size !== normalized.length) {
    throw new CommunityValidationError('methodologyTags must not contain duplicates', { field: 'methodologyTags' })
  }
  return normalized
}

export function isPlatformPersonaPrincipal(userId) {
  return typeof userId === 'string' && (isPlatformUserId(userId) || userId.startsWith('usr_persona_'))
}

function assertCreatableHandle(handle, profileKind) {
  const legacy = Object.prototype.hasOwnProperty.call(LEGACY_PROFILE_HANDLES, handle)
  const personalityName = Object.values(LEGACY_PROFILE_HANDLES).includes(handle)
  if (legacy || (RESERVED_PROFILE_HANDLES.has(handle) && !(personalityName && profileKind === 'platform_personality'))) {
    throw new CommunityValidationError(
      `Handle "${handle}" is reserved`,
      { code: 'RESERVED_HANDLE', field: 'handle' }
    )
  }
}

export function validatePublicProfileInput(rawInput, { ownerUserId, actorIsPlatform = false } = {}) {
  const ownerId = optionalOpaqueId(ownerUserId, 'ownerUserId')
  if (!ownerId) {
    throw new CommunityValidationError('ownerUserId is required', { field: 'ownerUserId' })
  }
  const data = assertRecord(rawInput, 'profile')
  assertAllowedKeys(data, ALLOWED_PROFILE_CREATE_KEYS, 'PublicProfile')

  const handle = formatHandle(data.handle)
  const displayName = requiredTrimmedText(data.displayName, 'displayName', 120)
  const profileKind = String(data.profileKind ?? '').trim()
  assertCreatableHandle(handle, profileKind)
  if (!PROFILE_KINDS.includes(profileKind)) {
    throw new CommunityValidationError(
      `profileKind must be one of: ${PROFILE_KINDS.join(', ')}`,
      { field: 'profileKind' }
    )
  }

  const visibility = data.visibility === undefined ? 'private' : String(data.visibility).trim()
  if (!PROFILE_VISIBILITIES.includes(visibility)) {
    throw new CommunityValidationError(
      `visibility must be one of: ${PROFILE_VISIBILITIES.join(', ')}`,
      { field: 'visibility' }
    )
  }

  const headline = optionalTrimmedText(data.headline, 'headline', 240)
  const philosophy = optionalTrimmedText(data.philosophy, 'philosophy', 4000)
  const methodologyTags = validateMethodologyTags(data.methodologyTags)
  const researchPartnerId = optionalOpaqueId(data.researchPartnerId, 'researchPartnerId')
  const publishedAgentSnapshotId = optionalOpaqueId(
    data.publishedAgentSnapshotId,
    'publishedAgentSnapshotId',
    SNAPSHOT_ID_PATTERN
  )
  const featuredScheduleId = optionalOpaqueId(data.featuredScheduleId, 'featuredScheduleId')
  const featuredPortfolioId = optionalOpaqueId(data.featuredPortfolioId, 'featuredPortfolioId')

  if (profileKind === 'platform_personality') {
    if (!actorIsPlatform && !isPlatformPersonaPrincipal(ownerId)) {
      throw new CommunityForbiddenError(
        'Only platform principals may create platform_personality profiles',
        { code: 'PLATFORM_PERSONALITY_FORBIDDEN' }
      )
    }
  }

  if (profileKind === 'member') {
    if (researchPartnerId || publishedAgentSnapshotId) {
      throw new CommunityValidationError(
        'Human member profiles cannot bind directly to an agent; create a secondary agent profile to showcase an agent',
        { code: 'MEMBER_PROFILE_FORBIDS_AGENT_BINDING', field: 'researchPartnerId' }
      )
    }
  }

  if (profileKind === 'agent' && !researchPartnerId) {
    throw new CommunityValidationError(
      'Showcased agent profiles require an opaque researchPartnerId reference',
      { code: 'AGENT_PROFILE_REQUIRES_PARTNER_REF', field: 'researchPartnerId' }
    )
  }

  let broadcasting = false
  let broadcastingSince = null
  if ('broadcasting' in data && data.broadcasting !== undefined) {
    if (typeof data.broadcasting !== 'boolean') {
      throw new CommunityValidationError('broadcasting must be true or false', { field: 'broadcasting' })
    }
    broadcasting = data.broadcasting
  } else if (profileKind === 'platform_personality' && featuredPortfolioId) {
    broadcasting = true
  }
  if (broadcasting && !featuredPortfolioId) {
    throw new CommunityValidationError('Choose a paper portfolio on this profile before broadcasting.', { field: 'broadcasting' })
  }
  if (broadcasting) broadcastingSince = new Date()

  return freezeDeep({
    ownerUserId: ownerId,
    primaryOwnerKey: profileKind === 'member' ? ownerId : null,
    handle,
    displayName,
    profileKind,
    visibility,
    headline,
    philosophy,
    methodologyTags,
    researchPartnerId,
    publishedAgentSnapshotId,
    featuredScheduleId,
    featuredPortfolioId,
    broadcasting,
    broadcastingSince
  })
}

export function validatePublicProfilePatch(rawPatch, existingProfile) {
  const patch = assertRecord(rawPatch, 'profilePatch')
  assertAllowedKeys(patch, ALLOWED_PROFILE_UPDATE_KEYS, 'PublicProfilePatch')
  const out = {}

  if ('displayName' in patch) out.displayName = requiredTrimmedText(patch.displayName, 'displayName', 120)
  if ('visibility' in patch) {
    const vis = String(patch.visibility ?? '').trim()
    if (!PROFILE_VISIBILITIES.includes(vis)) {
      throw new CommunityValidationError(`visibility must be one of: ${PROFILE_VISIBILITIES.join(', ')}`, { field: 'visibility' })
    }
    out.visibility = vis
  }
  if ('headline' in patch) out.headline = optionalTrimmedText(patch.headline, 'headline', 240)
  if ('philosophy' in patch) out.philosophy = optionalTrimmedText(patch.philosophy, 'philosophy', 4000)
  if ('methodologyTags' in patch) out.methodologyTags = validateMethodologyTags(patch.methodologyTags)
  if ('publishedAgentSnapshotId' in patch) {
    const snapId = optionalOpaqueId(patch.publishedAgentSnapshotId, 'publishedAgentSnapshotId', SNAPSHOT_ID_PATTERN)
    if (existingProfile?.profileKind === 'member' && snapId) {
      throw new CommunityValidationError(
        'Human member profiles cannot attach a publishedAgentSnapshotId',
        { code: 'MEMBER_PROFILE_FORBIDS_AGENT_BINDING', field: 'publishedAgentSnapshotId' }
      )
    }
    out.publishedAgentSnapshotId = snapId
  }
  if ('featuredScheduleId' in patch) out.featuredScheduleId = optionalOpaqueId(patch.featuredScheduleId, 'featuredScheduleId')
  if ('featuredPortfolioId' in patch) out.featuredPortfolioId = optionalOpaqueId(patch.featuredPortfolioId, 'featuredPortfolioId')
  if ('broadcasting' in patch) {
    if (typeof patch.broadcasting !== 'boolean') {
      throw new CommunityValidationError('broadcasting must be true or false', { field: 'broadcasting' })
    }
    out.broadcasting = patch.broadcasting
    if (patch.broadcasting === true && !existingProfile?.broadcasting) out.broadcastingSince = new Date()
  }
  const willBroadcast = 'broadcasting' in out ? out.broadcasting : Boolean(existingProfile?.broadcasting)
  const portfolioId = 'featuredPortfolioId' in out ? out.featuredPortfolioId : existingProfile?.featuredPortfolioId
  if (willBroadcast && !portfolioId) {
    throw new CommunityValidationError('Choose a paper portfolio on this profile before broadcasting.', { field: 'broadcasting' })
  }

  return freezeDeep(out)
}

function verifyConfigurationRecordContent(rawConfiguration) {
  try {
    return validateAgentConfiguration(rawConfiguration)
  } catch (err) {
    throw new CommunityValidationError(
      err?.message || 'Invalid AgentConfigurationVersion content',
      { code: 'INVALID_AGENT_CONFIGURATION', field: 'configurationVersionRecord.content' }
    )
  }
}

/**
 * Builds an immutable, content-addressed PublishedAgentSnapshot from an owned
 * ResearchPartner + AgentConfigurationVersion (when present) + ResearchMandateVersion.
 *
 * Per AGENT_CONFIGURATION_CONTRACT.md:
 * - Pins sourceConfigurationVersionId and sourceMandateVersionId as opaque provenance columns
 *   and does NOT copy the configuration body onto portableConfig unless includeConfiguration === true.
 * - Watchlists, hypotheses, and mandate objectives stay off portableConfig unless includeMandate === true.
 * - Never copies private sessions, messages, conversation drafts, dialogues, or memory.
 */
export function buildPortableAgentSnapshot({
  ownerUserId,
  partnerRecord,
  configurationVersionRecord = null,
  mandateVersionRecord,
  includeMandate = false,
  includeConfiguration = false,
  requireConfigurationVersion = false
}) {
  const ownerId = optionalOpaqueId(ownerUserId, 'ownerUserId')
  if (!ownerId) throw new CommunityValidationError('ownerUserId is required', { field: 'ownerUserId' })
  if (!partnerRecord || partnerRecord.status === 'archived') {
    throw new CommunityValidationError('Cannot publish an archived or missing ResearchPartner', { field: 'partnerId' })
  }
  if (partnerRecord.userId !== ownerId) {
    throw new CommunityForbiddenError('Cannot publish a ResearchPartner owned by another user')
  }
  if (!mandateVersionRecord || mandateVersionRecord.partnerId !== partnerRecord.id) {
    throw new CommunityValidationError('Mandate version does not belong to ResearchPartner', {
      code: 'AGENT_VERSION_PARTNER_MISMATCH',
      field: 'mandateVersionId'
    })
  }
  if (!Number.isSafeInteger(mandateVersionRecord.version) || mandateVersionRecord.version < 1) {
    throw new CommunityValidationError('Invalid mandateVersion number', { field: 'mandateVersion' })
  }

  if (requireConfigurationVersion && !configurationVersionRecord) {
    throw new CommunityValidationError('configurationVersionRecord is required', {
      code: 'CONFIGURATION_VERSION_REQUIRED',
      field: 'configurationVersionId'
    })
  }
  if (configurationVersionRecord && configurationVersionRecord.partnerId !== partnerRecord.id) {
    throw new CommunityValidationError('Configuration version does not belong to ResearchPartner', {
      code: 'AGENT_VERSION_PARTNER_MISMATCH',
      field: 'configurationVersionId'
    })
  }

  const ref = validateAgentReference(
    {
      agentId: partnerRecord.id,
      configurationVersionId: configurationVersionRecord ? configurationVersionRecord.id : null,
      mandateVersionId: mandateVersionRecord.id
    },
    { allowUnresolvedConfiguration: !requireConfigurationVersion && !configurationVersionRecord }
  )

  const agentName = validatePartnerName(partnerRecord.name)
  const validatedMandate = validateMandate(mandateVersionRecord.content)
  const validatedConfiguration = configurationVersionRecord
    ? verifyConfigurationRecordContent(configurationVersionRecord.content)
    : null

  const explicitIncludeMandate = Boolean(includeMandate)
  const explicitIncludeConfiguration = Boolean(includeConfiguration && validatedConfiguration)
  if (!ref.configurationVersionId && !explicitIncludeMandate) {
    throw new CommunityValidationError(
      'Snapshot must pin an AgentConfigurationVersion or explicitly include a published mandate (includeMandate: true)',
      { code: 'EMPTY_PORTABLE_SNAPSHOT' }
    )
  }

  const portableConfig = {
    schemaVersion: PORTABLE_AGENT_SNAPSHOT_SCHEMA_VERSION,
    agentName,
    hasConfigurationPin: Boolean(ref.configurationVersionId),
    includesConfiguration: explicitIncludeConfiguration,
    ...(explicitIncludeConfiguration ? { configuration: validatedConfiguration } : {}),
    includesMandate: explicitIncludeMandate,
    ...(explicitIncludeMandate ? { mandate: validatedMandate } : {}),
    conversePolicy: {
      scope: 'viewer_scoped',
      allowPublicMemoryWriteBack: false
    }
  }

  const hashPayload = {
    portableConfig,
    configurationPin: ref.configurationVersionId,
    mandatePin: ref.mandateVersionId
  }
  const contentHash = createHash('sha256').update(canonicalJson(hashPayload)).digest('hex')
  const id = `pas_${contentHash.slice(0, 28)}`

  return freezeDeep({
    id,
    ownerUserId: ownerId,
    sourceResearchPartnerId: ref.agentId,
    sourceConfigurationVersionId: ref.configurationVersionId,
    sourceMandateVersionId: ref.mandateVersionId,
    sourceMandateVersion: mandateVersionRecord.version,
    includesMandate: explicitIncludeMandate,
    schemaVersion: PORTABLE_AGENT_SNAPSHOT_SCHEMA_VERSION,
    contentHash,
    portableConfig
  })
}

/**
 * Public portable representation: omits internal ownerUserId and private ResearchPartner IDs.
 */
export function toPublicPortableAgentBundle(snapshotRecord) {
  if (!snapshotRecord?.id || !snapshotRecord?.portableConfig) {
    throw new CommunityValidationError('Invalid PublishedAgentSnapshot record')
  }
  return freezeDeep({
    snapshotId: snapshotRecord.id,
    schemaVersion: snapshotRecord.schemaVersion,
    contentHash: snapshotRecord.contentHash,
    portableConfig: snapshotRecord.portableConfig,
    createdAt: snapshotRecord.createdAt instanceof Date
      ? snapshotRecord.createdAt.toISOString()
      : snapshotRecord.createdAt ?? null
  })
}

function sanitizeEvidenceRefs(rawRefs) {
  if (!Array.isArray(rawRefs)) return []
  return rawRefs.slice(0, 50).map((ref, idx) => {
    const r = assertRecord(ref, `evidenceRefs[${idx}]`)
    return {
      source: requiredTrimmedText(String(r.source ?? r.sourceId ?? ''), `evidenceRefs[${idx}].source`, 80),
      sourceItemId: requiredTrimmedText(String(r.sourceItemId ?? r.id ?? ''), `evidenceRefs[${idx}].sourceItemId`, 191),
      asOf: r.asOf ? String(r.asOf).slice(0, 40) : null
    }
  })
}

function clipText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/** Fields safe to copy into a publication. Omits questions, messages, memory, and usage. */
export function projectPublishedResearch(report) {
  const findings = Array.isArray(report?.findings) ? report.findings : []
  const conclusions = findings.slice(0, 12).flatMap(item => {
    const claim = clipText(item?.claim || item?.summary || item?.title, 500)
    if (!claim) return []
    const assessment = clipText(item?.assessment, 24)
    const reasoning = clipText(item?.reasoning, 1200)
    const symbol = clipText(item?.symbol, 12)
    return [{
      claim,
      ...(assessment ? { assessment } : {}),
      ...(reasoning ? { reasoning } : {}),
      ...(symbol ? { symbol } : {})
    }]
  })
  const review = report?.analyticalReview
  const updated = new Set(Array.isArray(review?.updatedIds) ? review.updatedIds : [])
  const hypotheses = Array.isArray(review?.hypotheses) ? review.hypotheses : []
  const hypothesisRevisions = hypotheses.filter(row => (
    row && updated.has(row.id) && ['revised', 'challenged', 'retired'].includes(row.status)
  )).slice(0, 8).flatMap(row => {
    const statement = clipText(row.statement, 600)
    const reason = clipText(row.reason, 600)
    if (!statement || !reason) return []
    return [{ statement, status: row.status, reason }]
  })
  const outcomes = findings.slice(0, 12).flatMap(item => {
    const status = clipText(item?.observedOutcome?.status, 40)
    if (!status || status === 'not_applicable') return []
    const claim = clipText(item?.claim || item?.summary || item?.title, 200)
    if (!claim) return []
    return [{
      claim,
      symbol: clipText(item?.symbol, 12) || null,
      status,
      reason: clipText(item.observedOutcome.reason, 300) || null
    }]
  })
  return { conclusions, hypothesisRevisions, outcomes }
}

/**
 * Projects an existing completed ResearchSession or BotEvent researchBundle into an immutable
 * PublicResearchPublication without exposing private messages, conversation drafts, or raw rows.
 */
export function buildPublicResearchPublication({
  profile,
  publishedByUserId,
  sourceKind,
  sourceRecord,
  sessionDate,
  headline,
  summary,
  packageId = null,
  scheduleVersionId = null,
  slotKey = null,
  publishedAgentSnapshotId = null
}) {
  if (!profile || profile.status !== 'active') {
    throw new CommunityValidationError('Active profile is required to publish research', { field: 'profileId' })
  }
  if (profile.ownerUserId !== publishedByUserId) {
    throw new CommunityForbiddenError('Only the profile owner may publish research findings')
  }
  if (!PUBLIC_RESEARCH_SOURCE_KINDS.includes(sourceKind)) {
    throw new CommunityValidationError(
      `sourceKind must be one of: ${PUBLIC_RESEARCH_SOURCE_KINDS.join(', ')}`,
      { field: 'sourceKind' }
    )
  }
  if (typeof sessionDate !== 'string' || !SESSION_DATE_PATTERN.test(sessionDate)) {
    throw new CommunityValidationError('sessionDate must be YYYY-MM-DD', { field: 'sessionDate' })
  }

  const cleanHeadline = requiredTrimmedText(headline, 'headline', 240)
  const cleanSummary = requiredTrimmedText(summary, 'summary', 8000)
  const cleanPackageId = optionalOpaqueId(packageId, 'packageId')
  const cleanVersionId = optionalOpaqueId(scheduleVersionId, 'scheduleVersionId', /^schv_[a-f0-9]{28}$/)
  const cleanSlotKey = optionalTrimmedText(slotKey, 'slotKey', 80)
  const cleanSnapshotId = optionalOpaqueId(publishedAgentSnapshotId, 'publishedAgentSnapshotId', SNAPSHOT_ID_PATTERN)

  let publicPayload
  let sourceRefId

  if (sourceKind === 'research_session') {
    const session = assertRecord(sourceRecord, 'sourceRecord')
    sourceRefId = optionalOpaqueId(session.id, 'sourceRecord.id')
    if (!sourceRefId) throw new CommunityValidationError('ResearchSession id is required', { field: 'sourceRecord.id' })
    if (session.status !== 'completed' || !session.report || typeof session.report !== 'object') {
      throw new CommunityValidationError(
        'Only completed ResearchSessions with a structured report can be published',
        { code: 'INCOMPLETE_RESEARCH_SESSION', field: 'sourceRecord.status' }
      )
    }
    const report = session.report
    const findings = Array.isArray(report.findings)
      ? report.findings.slice(0, 20).map((f, i) => {
          if (typeof f === 'string') return { summary: requiredTrimmedText(f, `findings[${i}]`, 1000) }
          const item = assertRecord(f, `findings[${i}]`)
          return {
            title: optionalTrimmedText(item.title, `findings[${i}].title`, 200),
            summary: requiredTrimmedText(item.summary ?? item.claim ?? '', `findings[${i}].summary`, 2000)
          }
        })
      : []

    publicPayload = {
      projectionVersion: '1.0.0',
      sourceKind: 'research_session',
      mandateVersion: Number.isSafeInteger(session.mandateVersion) ? session.mandateVersion : null,
      findings,
      ...projectPublishedResearch(report),
      citedEvidenceRefs: sanitizeEvidenceRefs(report.evidenceReferences ?? report.sources ?? [])
    }
  } else if (sourceKind === 'research_ledger_finding') {
    // A published research-ledger finding: claim, basis, limits and the cited evidence with provenance.
    const finding = assertRecord(sourceRecord, 'sourceRecord')
    sourceRefId = optionalOpaqueId(finding.id, 'sourceRecord.id')
    if (!sourceRefId) throw new CommunityValidationError('Research finding id is required', { field: 'sourceRecord.id' })
    if (finding.kind !== 'finding' || finding.status !== 'published') {
      throw new CommunityValidationError('Only published research findings can be projected', { code: 'UNPUBLISHED_FINDING', field: 'sourceRecord.status' })
    }
    const body = assertRecord(finding.body, 'sourceRecord.body')
    const claim = requiredTrimmedText(body.claim, 'claim', 800)
    const evidence = (Array.isArray(finding.evidence) ? finding.evidence : []).slice(0, 12).map((e, i) => ({
      title: requiredTrimmedText(e.title, `evidence[${i}].title`, 300),
      relation: optionalTrimmedText(e.relation, `evidence[${i}].relation`, 24),
      sourceKind: optionalTrimmedText(e.sourceKind, `evidence[${i}].sourceKind`, 24),
      evidenceClass: optionalTrimmedText(e.evidenceClass, `evidence[${i}].evidenceClass`, 24),
      sourceRef: optionalTrimmedText(e.sourceRef, `evidence[${i}].sourceRef`, 300),
      url: typeof e.url === 'string' && e.url.startsWith('https://') ? e.url.slice(0, 500) : null,
      asOf: optionalTrimmedText(e.session, `evidence[${i}].session`, 10)
    }))
    if (!evidence.length) {
      throw new CommunityValidationError('A public finding must cite evidence', { code: 'UNCITED_FINDING', field: 'sourceRecord.evidence' })
    }
    publicPayload = {
      projectionVersion: '1.0.0',
      sourceKind: 'research_ledger_finding',
      workflow: optionalTrimmedText(body.workflow, 'workflow', 80),
      symbol: optionalTrimmedText(finding.symbol, 'symbol', 16),
      claim,
      basis: requiredTrimmedText(body.basis, 'basis', 1500),
      implications: Array.isArray(body.implications) ? body.implications.slice(0, 5).map(x => String(x).slice(0, 300)) : [],
      limitations: Array.isArray(body.limitations) ? body.limitations.slice(0, 5).map(x => String(x).slice(0, 300)) : [],
      relatesTo: finding.relatesTo && typeof finding.relatesTo === 'object'
        ? { kind: optionalTrimmedText(finding.relatesTo.kind, 'relatesTo.kind', 24), title: optionalTrimmedText(finding.relatesTo.title, 'relatesTo.title', 300) }
        : null,
      evidence,
      conclusions: [{ claim, reasoning: requiredTrimmedText(body.basis, 'basis', 1200), ...(finding.symbol ? { symbol: String(finding.symbol).slice(0, 12) } : {}) }],
      citedEvidenceRefs: evidence.filter(e => e.sourceRef).map(e => ({ source: e.sourceKind || 'engine', sourceItemId: e.sourceRef.slice(0, 191), asOf: e.asOf }))
    }
  } else {
    const event = assertRecord(sourceRecord, 'sourceRecord')
    sourceRefId = optionalOpaqueId(event.id, 'sourceRecord.id')
    if (!sourceRefId) throw new CommunityValidationError('BotEvent id is required', { field: 'sourceRecord.id' })
    const replayed = replayStoredResearchCycle(event)
    if (replayed.failure || !replayed.decision) {
      throw new CommunityValidationError(
        'Failed or decision-less BotEvent research cycles cannot be published as public findings',
        { code: 'INCOMPLETE_BOT_RESEARCH_BUNDLE', field: 'sourceRecord' }
      )
    }
    const bundleHash = createHash('sha256').update(canonicalJson(replayed.bundle)).digest('hex')
    publicPayload = {
      projectionVersion: '1.0.0',
      sourceKind: 'bot_research_bundle',
      definitionId: replayed.bundle.definitionId,
      definitionVersion: replayed.definitionVersion,
      snapshotFingerprint: replayed.bundle.snapshotFingerprint ?? null,
      researchBundleHash: bundleHash,
      citedEvidenceRefs: sanitizeEvidenceRefs(replayed.evidenceReferences),
      structuredDecision: replayed.decision
    }
  }

  return freezeDeep({
    profileId: profile.id,
    packageId: cleanPackageId,
    scheduleVersionId: cleanVersionId,
    slotKey: cleanSlotKey,
    publishedAgentSnapshotId: cleanSnapshotId,
    sourceKind,
    sourceRefId,
    sessionDate,
    headline: cleanHeadline,
    summary: cleanSummary,
    publicPayload,
    publishedByUserId
  })
}

/**
 * Enforces the Converse isolation contract:
 * Viewer conversations bind strictly to viewerUserId + an immutable PublishedAgentSnapshot
 * (and optional PublicResearchPublication), never permitting write-back to the public agent's
 * canonical ResearchPartner memory, theses, or conversation state.
 */
export function buildViewerScopedConverseContext({
  viewerUserId,
  profile,
  publishedSnapshot,
  publication = null,
  attemptedWriteBackTargetPartnerId = null
}) {
  const viewerId = optionalOpaqueId(viewerUserId, 'viewerUserId')
  if (!viewerId) {
    throw new CommunityValidationError('Authenticated viewerUserId is required to converse', { field: 'viewerUserId' })
  }
  if (attemptedWriteBackTargetPartnerId) {
    throw new CommunityForbiddenError(
      'Converse sessions are viewer-scoped and must never write back to a public agent record',
      { code: 'PUBLIC_AGENT_MEMORY_WRITEBACK_FORBIDDEN' }
    )
  }
  if (!profile || profile.status !== 'active' || profile.visibility !== 'public') {
    throw new CommunityForbiddenError('Converse is only available on active public profiles')
  }
  if (!publishedSnapshot || publishedSnapshot.id !== profile.publishedAgentSnapshotId) {
    throw new CommunityValidationError(
      'Profile does not expose an immutable PublishedAgentSnapshot for conversation',
      { code: 'MISSING_PUBLISHED_AGENT_SNAPSHOT' }
    )
  }
  if (publication && publication.profileId !== profile.id) {
    throw new CommunityValidationError('Publication does not belong to target profile', { field: 'publicationId' })
  }

  return freezeDeep({
    scope: 'viewer_scoped',
    viewerUserId: viewerId,
    profileId: profile.id,
    profileHandle: profile.handle,
    publishedAgentBundle: toPublicPortableAgentBundle(publishedSnapshot),
    contextPublicationId: publication?.id ?? null,
    contextSummary: publication
      ? {
          sessionDate: publication.sessionDate,
          headline: publication.headline,
          summary: publication.summary,
          citedEvidenceRefs: publication.publicPayload?.citedEvidenceRefs ?? []
        }
      : null,
    allowPublicMemoryWriteBack: false
  })
}
