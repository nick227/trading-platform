/**
 * Reference-Only Schedule Manifest & Version-Pinning Contracts (MR 1.1)
 *
 * Architectural invariants:
 * - Schedule manifests reference existing bot templates (BotTemplate), AI bot definitions
 *   (botDefinitions.js), and immutable PublishedAgentSnapshots / ResearchPartner mandate refs.
 * - Manifests never embed duplicate prompts, model IDs, tool allowlists, risk code, or credentials.
 * - ResearchPaperStrategyVersion references are structurally supported behind an explicit runtime
 *   compatibility gate (default false until verified against the unified paper simulation runtime).
 */
import { createHash } from 'node:crypto'
import { defaultAiBotDefinitionRegistry } from '../ai/botDefinitions.js'
import { PERSONAL_TRADER_APPROVAL_MODES } from '../ai/personalAiTraderService.js'
import { MICROS_SCALE, toMicros } from '../../domain/money.js'
import { canonicalJson, validateAgentReference } from './profileDomain.js'
import { CommunityValidationError } from './errors.js'

export const SCHEDULE_MANIFEST_SCHEMA_VERSION = '1.0.0'
export const SCHEDULE_VISIBILITIES = Object.freeze(['draft', 'unlisted', 'public'])
export const SCHEDULE_SLOT_CATEGORIES = Object.freeze(['research', 'execution', 'risk_guard'])
export const SCHEDULE_CADENCE_KINDS = Object.freeze([
  'every_session',
  'weekly_day',
  'monthly_session',
  'intraday_continuous'
])
export const SCHEDULE_WINDOWS_ET = Object.freeze(['pre_open', 'market_open', 'intraday', 'post_close'])
export const SCHEDULE_WEEKDAYS = Object.freeze(['MON', 'TUE', 'WED', 'THU', 'FRI'])
export const SCHEDULE_TARGET_REF_TYPES = Object.freeze([
  'bot_template',
  'ai_bot_definition',
  'research_partner_mandate',
  'research_paper_strategy'
])
export const RESEARCH_SLOT_TASK_KINDS = Object.freeze([
  'market_review',
  'company_financials',
  'weekly_assessment',
  'thesis_review',
  'sector_scan'
])
export const INSTALLATION_APPROVAL_MODES = Object.freeze(Object.keys(PERSONAL_TRADER_APPROVAL_MODES))

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{1,78}[a-z0-9])?$/
const SLOT_KEY_PATTERN = /^[a-z][a-z0-9_]{1,79}$/
const TOKEN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{1,190}$/
const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/
const SNAPSHOT_ID_PATTERN = /^pas_[a-f0-9]{28}$/
const SYMBOL_PATTERN = /^[A-Z0-9][A-Z0-9.^-]{0,15}$/

const FORBIDDEN_DUPLICATE_DEFINITION_KEYS = new Set([
  'prompt', 'systemPrompt', 'reasoningInstructions', 'philosophy', 'mandate',
  'model', 'provider', 'researchTools', 'tools', 'contextModules', 'evidenceSources',
  'riskPolicy', 'riskPolicyId', 'rules', 'apiKey', 'brokerConnectionId', 'portfolioId'
])

const ALLOWED_MANIFEST_KEYS = new Set(['schemaVersion', 'recommendedCapital', 'slots'])
const ALLOWED_SLOT_KEYS = new Set(['slotKey', 'title', 'description', 'category', 'cadence', 'allocationWeightBps', 'target'])
const ALLOWED_CADENCE_KEYS = new Set(['kind', 'windowEt', 'weekday', 'sessionOrdinal'])
const ALLOWED_BOT_PARAMETER_OVERRIDE_KEYS = new Set(['tickers', 'maxOrderNotionalRatioBps'])
const ALLOWED_CUSTOMIZATION_KEYS = new Set(['disabledSlotKeys', 'tickersOverride'])

function freezeDeep(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeDeep(child)
    Object.freeze(value)
  }
  return value
}

function assertRecord(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CommunityValidationError(`${field} must be an object`, { field })
  }
  return value
}

function assertAllowedKeys(obj, allowed, fieldPrefix) {
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_DUPLICATE_DEFINITION_KEYS.has(key)) {
      throw new CommunityValidationError(
        `${fieldPrefix} must reference existing definitions rather than embed "${key}"`,
        { code: 'DUPLICATE_DEFINITION_FORBIDDEN', field: `${fieldPrefix}.${key}` }
      )
    }
    if (!allowed.has(key)) {
      throw new CommunityValidationError(`Unsupported field: ${fieldPrefix}.${key}`, { field: `${fieldPrefix}.${key}` })
    }
  }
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

export function normalizeScheduleSlug(rawSlug) {
  if (typeof rawSlug !== 'string') {
    throw new CommunityValidationError('Schedule slug must be a string', { field: 'slug' })
  }
  const slug = rawSlug.trim().toLowerCase()
  if (!SLUG_PATTERN.test(slug)) {
    throw new CommunityValidationError(
      'Schedule slug must be 3-80 lowercase letters, numbers, hyphens, or underscores',
      { code: 'INVALID_SCHEDULE_SLUG', field: 'slug' }
    )
  }
  return slug
}

export function validatePositiveCapitalMicros(value, field = 'allocatedCapital') {
  let micros
  try {
    micros = toMicros(value)
  } catch {
    throw new CommunityValidationError(`Invalid monetary amount for ${field}`, { field })
  }
  // Minimum $100.00 simulated allocation, maximum $10,000,000.00
  const minMicros = 100n * MICROS_SCALE
  const maxMicros = 10_000_000n * MICROS_SCALE
  if (micros < minMicros || micros > maxMicros) {
    throw new CommunityValidationError(
      `${field} must be between $100 and $10,000,000`,
      { code: 'INVALID_CAPITAL_AMOUNT', field }
    )
  }
  return micros
}

function validateCadence(rawCadence, fieldPrefix) {
  const cadence = assertRecord(rawCadence, fieldPrefix)
  assertAllowedKeys(cadence, ALLOWED_CADENCE_KEYS, fieldPrefix)
  const kind = String(cadence.kind ?? '').trim()
  if (!SCHEDULE_CADENCE_KINDS.includes(kind)) {
    throw new CommunityValidationError(
      `${fieldPrefix}.kind must be one of: ${SCHEDULE_CADENCE_KINDS.join(', ')}`,
      { field: `${fieldPrefix}.kind` }
    )
  }

  const windowEt = cadence.windowEt === undefined
    ? (kind === 'intraday_continuous' ? 'intraday' : 'post_close')
    : String(cadence.windowEt).trim()
  if (!SCHEDULE_WINDOWS_ET.includes(windowEt)) {
    throw new CommunityValidationError(
      `${fieldPrefix}.windowEt must be one of: ${SCHEDULE_WINDOWS_ET.join(', ')}`,
      { field: `${fieldPrefix}.windowEt` }
    )
  }
  if (kind === 'intraday_continuous' && windowEt !== 'intraday') {
    throw new CommunityValidationError(
      `${fieldPrefix}.windowEt must be "intraday" for intraday_continuous cadence`,
      { field: `${fieldPrefix}.windowEt` }
    )
  }

  const out = { kind, windowEt }

  if (kind === 'weekly_day') {
    const weekday = String(cadence.weekday ?? '').trim().toUpperCase()
    if (!SCHEDULE_WEEKDAYS.includes(weekday)) {
      throw new CommunityValidationError(
        `${fieldPrefix}.weekday must be one of: ${SCHEDULE_WEEKDAYS.join(', ')}`,
        { field: `${fieldPrefix}.weekday` }
      )
    }
    out.weekday = weekday
  } else if (cadence.weekday !== undefined) {
    throw new CommunityValidationError(`${fieldPrefix}.weekday is only valid for weekly_day cadence`, { field: `${fieldPrefix}.weekday` })
  }

  if (kind === 'monthly_session') {
    const ord = cadence.sessionOrdinal
    if (!Number.isInteger(ord) || ord < 1 || ord > 20) {
      throw new CommunityValidationError(`${fieldPrefix}.sessionOrdinal must be an integer 1..20`, { field: `${fieldPrefix}.sessionOrdinal` })
    }
    out.sessionOrdinal = ord
  } else if (cadence.sessionOrdinal !== undefined) {
    throw new CommunityValidationError(`${fieldPrefix}.sessionOrdinal is only valid for monthly_session cadence`, { field: `${fieldPrefix}.sessionOrdinal` })
  }

  return out
}

function validateSymbolList(rawSymbols, field) {
  if (!Array.isArray(rawSymbols) || rawSymbols.length === 0 || rawSymbols.length > 25) {
    throw new CommunityValidationError(`${field} must be a non-empty array of up to 25 symbols`, { field })
  }
  const normalized = rawSymbols.map(s => String(s ?? '').trim().toUpperCase())
  if (normalized.some(s => !SYMBOL_PATTERN.test(s))) {
    throw new CommunityValidationError(`${field} contains an invalid ticker symbol`, { field })
  }
  if (new Set(normalized).size !== normalized.length) {
    throw new CommunityValidationError(`${field} must not contain duplicate symbols`, { field })
  }
  return normalized
}

function validateSlotTarget(rawTarget, category, fieldPrefix, { allowResearchPaperStrategyRefs, registeredAiDefinitions, knownTemplateIds }) {
  const target = assertRecord(rawTarget, fieldPrefix)
  for (const key of Object.keys(target)) {
    if (FORBIDDEN_DUPLICATE_DEFINITION_KEYS.has(key)) {
      throw new CommunityValidationError(
        `${fieldPrefix} must reference existing definitions rather than embed "${key}"`,
        { code: 'DUPLICATE_DEFINITION_FORBIDDEN', field: `${fieldPrefix}.${key}` }
      )
    }
  }

  const refType = String(target.refType ?? '').trim()
  if (!SCHEDULE_TARGET_REF_TYPES.includes(refType)) {
    throw new CommunityValidationError(
      `${fieldPrefix}.refType must be one of: ${SCHEDULE_TARGET_REF_TYPES.join(', ')}`,
      { field: `${fieldPrefix}.refType` }
    )
  }

  if (refType === 'bot_template') {
    assertAllowedKeys(target, new Set(['refType', 'templateId', 'parameterOverrides']), fieldPrefix)
    const templateId = requiredText(target.templateId, `${fieldPrefix}.templateId`, 191)
    if (!TOKEN_PATTERN.test(templateId)) {
      throw new CommunityValidationError(`Invalid templateId in ${fieldPrefix}`, { field: `${fieldPrefix}.templateId` })
    }
    if (knownTemplateIds && !knownTemplateIds.has(templateId)) {
      throw new CommunityValidationError(`Unknown BotTemplate reference: ${templateId}`, {
        code: 'UNKNOWN_BOT_TEMPLATE_REF',
        field: `${fieldPrefix}.templateId`
      })
    }
    let parameterOverrides = null
    if (target.parameterOverrides !== undefined && target.parameterOverrides !== null) {
      const po = assertRecord(target.parameterOverrides, `${fieldPrefix}.parameterOverrides`)
      assertAllowedKeys(po, ALLOWED_BOT_PARAMETER_OVERRIDE_KEYS, `${fieldPrefix}.parameterOverrides`)
      parameterOverrides = {}
      if (po.tickers !== undefined) {
        parameterOverrides.tickers = validateSymbolList(po.tickers, `${fieldPrefix}.parameterOverrides.tickers`)
      }
      if (po.maxOrderNotionalRatioBps !== undefined) {
        if (!Number.isInteger(po.maxOrderNotionalRatioBps) || po.maxOrderNotionalRatioBps < 100 || po.maxOrderNotionalRatioBps > 10_000) {
          throw new CommunityValidationError(
            `${fieldPrefix}.parameterOverrides.maxOrderNotionalRatioBps must be 100..10000`,
            { field: `${fieldPrefix}.parameterOverrides.maxOrderNotionalRatioBps` }
          )
        }
        parameterOverrides.maxOrderNotionalRatioBps = po.maxOrderNotionalRatioBps
      }
    }
    return {
      refType,
      templateId,
      ...(parameterOverrides && Object.keys(parameterOverrides).length ? { parameterOverrides } : {})
    }
  }

  if (refType === 'ai_bot_definition') {
    assertAllowedKeys(target, new Set(['refType', 'definitionId', 'definitionVersion']), fieldPrefix)
    const definitionId = requiredText(target.definitionId, `${fieldPrefix}.definitionId`, 80)
    const definitionVersion = requiredText(target.definitionVersion, `${fieldPrefix}.definitionVersion`, 32)
    if (!SEMVER_PATTERN.test(definitionVersion)) {
      throw new CommunityValidationError(`Invalid semver in ${fieldPrefix}.definitionVersion`, { field: `${fieldPrefix}.definitionVersion` })
    }
    if (registeredAiDefinitions && !registeredAiDefinitions.get(definitionId, definitionVersion)) {
      throw new CommunityValidationError(
        `Unknown AI bot definition reference: ${definitionId}@${definitionVersion}`,
        { code: 'UNKNOWN_AI_BOT_DEFINITION_REF', field: `${fieldPrefix}.definitionId` }
      )
    }
    return { refType, definitionId, definitionVersion }
  }

  if (refType === 'research_partner_mandate') {
    assertAllowedKeys(target, new Set(['refType', 'publishedAgentSnapshotId', 'taskKind']), fieldPrefix)
    if (category !== 'research') {
      throw new CommunityValidationError(
        'research_partner_mandate targets may only be scheduled in "research" category slots',
        { code: 'INVALID_RESEARCH_PARTNER_SLOT_CATEGORY', field: `${fieldPrefix}.refType` }
      )
    }
    const publishedAgentSnapshotId = requiredText(
      target.publishedAgentSnapshotId,
      `${fieldPrefix}.publishedAgentSnapshotId`,
      64
    )
    if (!SNAPSHOT_ID_PATTERN.test(publishedAgentSnapshotId)) {
      throw new CommunityValidationError(
        `${fieldPrefix}.publishedAgentSnapshotId must reference an immutable pas_* snapshot`,
        { field: `${fieldPrefix}.publishedAgentSnapshotId` }
      )
    }
    const taskKind = String(target.taskKind ?? '').trim()
    if (!RESEARCH_SLOT_TASK_KINDS.includes(taskKind)) {
      throw new CommunityValidationError(
        `${fieldPrefix}.taskKind must be one of: ${RESEARCH_SLOT_TASK_KINDS.join(', ')}`,
        { field: `${fieldPrefix}.taskKind` }
      )
    }
    return { refType, publishedAgentSnapshotId, taskKind }
  }

  // refType === 'research_paper_strategy'
  assertAllowedKeys(target, new Set(['refType', 'strategyId', 'version']), fieldPrefix)
  const strategyId = requiredText(target.strategyId, `${fieldPrefix}.strategyId`, 191)
  if (!TOKEN_PATTERN.test(strategyId)) {
    throw new CommunityValidationError(`Invalid strategyId in ${fieldPrefix}`, { field: `${fieldPrefix}.strategyId` })
  }
  if (!Number.isSafeInteger(target.version) || target.version < 1) {
    throw new CommunityValidationError(`${fieldPrefix}.version must be a positive integer`, { field: `${fieldPrefix}.version` })
  }
  if (!allowResearchPaperStrategyRefs) {
    throw new CommunityValidationError(
      'ResearchPaperStrategyVersion schedule references are disabled until unified paper simulation runtime compatibility is verified',
      { code: 'RESEARCH_PAPER_STRATEGY_RUNTIME_UNVERIFIED', field: `${fieldPrefix}.refType` }
    )
  }
  return { refType, strategyId, version: target.version }
}

export function validateScheduleManifest(
  rawManifest,
  {
    allowResearchPaperStrategyRefs = false,
    registeredAiDefinitions = defaultAiBotDefinitionRegistry,
    knownTemplateIds = null
  } = {}
) {
  const data = assertRecord(rawManifest, 'manifest')
  assertAllowedKeys(data, ALLOWED_MANIFEST_KEYS, 'manifest')

  const schemaVersion = data.schemaVersion === undefined
    ? SCHEDULE_MANIFEST_SCHEMA_VERSION
    : String(data.schemaVersion).trim()
  if (schemaVersion !== SCHEDULE_MANIFEST_SCHEMA_VERSION) {
    throw new CommunityValidationError(
      `Unsupported schedule manifest schemaVersion: ${schemaVersion}`,
      { field: 'manifest.schemaVersion' }
    )
  }

  const defaultCapitalMicros = validatePositiveCapitalMicros(
    data.recommendedCapital ?? 10_000,
    'manifest.recommendedCapital'
  )

  if (!Array.isArray(data.slots) || data.slots.length === 0 || data.slots.length > 20) {
    throw new CommunityValidationError('manifest.slots must contain 1 to 20 slots', { field: 'manifest.slots' })
  }

  const seenSlotKeys = new Set()
  let totalExecutionWeightBps = 0
  let executionSlotCount = 0

  const slots = data.slots.map((rawSlot, idx) => {
    const prefix = `manifest.slots[${idx}]`
    const slot = assertRecord(rawSlot, prefix)
    assertAllowedKeys(slot, ALLOWED_SLOT_KEYS, prefix)

    const slotKey = String(slot.slotKey ?? '').trim()
    if (!SLOT_KEY_PATTERN.test(slotKey)) {
      throw new CommunityValidationError(`Invalid slotKey at ${prefix}`, { field: `${prefix}.slotKey` })
    }
    if (seenSlotKeys.has(slotKey)) {
      throw new CommunityValidationError(`Duplicate slotKey "${slotKey}" in manifest`, { field: `${prefix}.slotKey` })
    }
    seenSlotKeys.add(slotKey)

    const title = requiredText(slot.title, `${prefix}.title`, 120)
    const description = optionalText(slot.description, `${prefix}.description`, 400)
    const category = String(slot.category ?? '').trim()
    if (!SCHEDULE_SLOT_CATEGORIES.includes(category)) {
      throw new CommunityValidationError(
        `${prefix}.category must be one of: ${SCHEDULE_SLOT_CATEGORIES.join(', ')}`,
        { field: `${prefix}.category` }
      )
    }

    const cadence = validateCadence(slot.cadence, `${prefix}.cadence`)
    const target = validateSlotTarget(slot.target, category, `${prefix}.target`, {
      allowResearchPaperStrategyRefs,
      registeredAiDefinitions,
      knownTemplateIds
    })

    let allocationWeightBps = null
    if (category === 'execution') {
      executionSlotCount += 1
      if (!Number.isInteger(slot.allocationWeightBps) || slot.allocationWeightBps < 1 || slot.allocationWeightBps > 10_000) {
        throw new CommunityValidationError(
          `${prefix}.allocationWeightBps is required (1..10000 bps) for execution slots`,
          { field: `${prefix}.allocationWeightBps` }
        )
      }
      allocationWeightBps = slot.allocationWeightBps
      totalExecutionWeightBps += allocationWeightBps
    } else if (slot.allocationWeightBps !== undefined && slot.allocationWeightBps !== null) {
      throw new CommunityValidationError(
        `${prefix}.allocationWeightBps is only permitted on execution slots`,
        { field: `${prefix}.allocationWeightBps` }
      )
    }

    return {
      slotKey,
      title,
      ...(description ? { description } : {}),
      category,
      cadence,
      ...(allocationWeightBps !== null ? { allocationWeightBps } : {}),
      target
    }
  })

  if (executionSlotCount > 0 && totalExecutionWeightBps > 10_000) {
    throw new CommunityValidationError(
      `Sum of execution slot allocationWeightBps (${totalExecutionWeightBps}) cannot exceed 10000 bps (100%)`,
      { code: 'EXECUTION_WEIGHT_OVERFLOW', field: 'manifest.slots' }
    )
  }

  const normalizedManifest = {
    schemaVersion: SCHEDULE_MANIFEST_SCHEMA_VERSION,
    recommendedCapital: Number(defaultCapitalMicros / MICROS_SCALE),
    slots
  }

  const manifestHash = createHash('sha256').update(canonicalJson(normalizedManifest)).digest('hex')

  return freezeDeep({
    manifest: normalizedManifest,
    manifestHash,
    defaultCapitalMicros
  })
}

export function computeScheduleVersionId(packageId, versionNumber, manifestHash) {
  const digest = createHash('sha256')
    .update(`${packageId}:${versionNumber}:${manifestHash}`)
    .digest('hex')
  return `schv_${digest.slice(0, 28)}`
}

export function validateInstallationCustomization(rawCustomization, manifest) {
  if (rawCustomization === null || rawCustomization === undefined) {
    return { isCustomized: false, customization: null }
  }
  const data = assertRecord(rawCustomization, 'customization')
  assertAllowedKeys(data, ALLOWED_CUSTOMIZATION_KEYS, 'customization')

  const validSlotKeys = new Set((manifest?.slots ?? []).map(s => s.slotKey))
  const out = {}

  if (data.disabledSlotKeys !== undefined) {
    if (!Array.isArray(data.disabledSlotKeys)) {
      throw new CommunityValidationError('customization.disabledSlotKeys must be an array', { field: 'customization.disabledSlotKeys' })
    }
    const disabled = data.disabledSlotKeys.map(k => String(k ?? '').trim())
    if (disabled.some(k => !validSlotKeys.has(k))) {
      throw new CommunityValidationError('customization.disabledSlotKeys references an unknown slotKey', { field: 'customization.disabledSlotKeys' })
    }
    if (new Set(disabled).size !== disabled.length) {
      throw new CommunityValidationError('customization.disabledSlotKeys contains duplicates', { field: 'customization.disabledSlotKeys' })
    }
    if (disabled.length > 0 && disabled.length === validSlotKeys.size) {
      throw new CommunityValidationError('customization.disabledSlotKeys cannot disable every slot in the schedule', { field: 'customization.disabledSlotKeys' })
    }
    if (disabled.length > 0) out.disabledSlotKeys = disabled
  }

  if (data.tickersOverride !== undefined) {
    out.tickersOverride = validateSymbolList(data.tickersOverride, 'customization.tickersOverride')
  }

  const isCustomized = Object.keys(out).length > 0
  return {
    isCustomized,
    customization: isCustomized ? freezeDeep(out) : null
  }
}

/**
 * Validates local recipient AgentReference bindings (slotKey -> { agentId, configurationVersionId, mandateVersionId })
 * stored on ProgramInstallation when research slots bind to local recipient agent instances.
 */
export function validateInstallationAgentBindings(rawBindings, manifest) {
  if (rawBindings === null || rawBindings === undefined) return null
  const bindings = assertRecord(rawBindings, 'agentBindings')
  const researchSlots = new Set(
    (manifest?.slots ?? [])
      .filter(s => s.target?.refType === 'research_partner_mandate')
      .map(s => s.slotKey)
  )
  const out = {}
  for (const [slotKey, refValue] of Object.entries(bindings)) {
    if (!researchSlots.has(slotKey)) {
      throw new CommunityValidationError(
        `agentBindings slot "${slotKey}" is not an agent research slot in the schedule manifest`,
        { field: `agentBindings.${slotKey}` }
      )
    }
    out[slotKey] = validateAgentReference(refValue, { allowUnresolvedConfiguration: false })
  }
  return Object.keys(out).length ? freezeDeep(out) : null
}
