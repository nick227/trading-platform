/**
 * AgentConfigurationVersion content.
 * Sources and tools stay selectable. Personality is data on the same row.
 */
import { AGENT_INFORMATION_SOURCES, resolveInformationAccess } from './agentInformationCatalog.js'
import { PERSONALITY_PRESETS, validateMethodology, validatePersonality } from './agentPersonality.js'
import { listPersonalityRoster } from '../community/personalityRoster.js'

const CONTENT_KEYS = ['sources', 'tools', 'personality', 'methodology', 'starter', 'assets', 'aggressiveness', 'riskTolerance']
const STARTERS = new Set(listPersonalityRoster().map(row => row.handle))
const METHOD_PRESET = {
  evidence_first: 'balanced',
  contradiction_seeking: 'skeptical',
  hypothesis_seeking: 'exploratory'
}

function integerScale(value, field) {
  if (!Number.isInteger(value) || value < 1 || value > 9) throw new Error('Invalid agent configuration ' + field)
  return value
}

function validateAssets(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid agent configuration assets')
  if (Object.keys(value).some(key => key !== 'kind' && key !== 'symbols')) throw new Error('Invalid agent configuration assets')
  if (value.kind !== 'spy' && value.kind !== 'qqq' && value.kind !== 'stocks') throw new Error('Invalid agent configuration assets')
  const raw = value.kind === 'spy' ? ['SPY'] : value.kind === 'qqq' ? ['QQQ'] : value.symbols
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 25) throw new Error('Invalid agent configuration assets')
  const symbols = raw.map(symbol => String(symbol).trim().toUpperCase())
  if (symbols.some(symbol => !/^[A-Z][A-Z0-9.]{0,9}$/.test(symbol))) throw new Error('Invalid agent configuration assets')
  if (new Set(symbols).size !== symbols.length) throw new Error('Invalid agent configuration assets')
  return Object.freeze({ kind: value.kind, symbols: Object.freeze(symbols) })
}

export function canReadConfiguration(readerUserId, ownerUserId) {
  return readerUserId === ownerUserId || ownerUserId === 'usr_platform_canonical' ||
    (typeof ownerUserId === 'string' && ownerUserId.startsWith('usr_platform_'))
}

export function validateAgentConfiguration(content, { requirePersonality = false } = {}) {
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    throw new Error('Invalid agent configuration')
  }
  if (Object.keys(content).some(key => !CONTENT_KEYS.includes(key))) {
    throw new Error('Invalid agent configuration')
  }
  const startKeys = ['starter', 'assets', 'aggressiveness', 'riskTolerance']
  const supplied = startKeys.filter(key => content[key] != null)
  if (supplied.length > 0 && supplied.length < startKeys.length) throw new Error('Invalid agent configuration')
  const access = resolveInformationAccess(content)
  const methodology = content.methodology ? validateMethodology(content.methodology) : 'evidence_first'
  const personality = content.personality
    ? validatePersonality(content.personality)
    : PERSONALITY_PRESETS[METHOD_PRESET[methodology]].personality
  if (requirePersonality && !personality) throw new Error('Invalid agent configuration personality')
  const saved = {
    sources: access.sources,
    tools: access.tools,
    personality,
    methodology
  }
  if (supplied.length === startKeys.length) {
    if (!STARTERS.has(content.starter)) throw new Error('Invalid agent configuration starter')
    saved.starter = content.starter
    saved.assets = validateAssets(content.assets)
    saved.aggressiveness = integerScale(content.aggressiveness, 'aggressiveness')
    saved.riskTolerance = integerScale(content.riskTolerance, 'riskTolerance')
  }
  return Object.freeze(saved)
}

export function publicConfigurationSchema() {
  return {
    tone: ['formal', 'plain', 'direct'],
    level: ['low', 'medium', 'high'],
    evidencePreference: ['primary', 'balanced', 'contrarian'],
    methodology: ['evidence_first', 'hypothesis_seeking', 'contradiction_seeking'],
    conversational: ['tone', 'humor', 'verbosity', 'assertiveness', 'technicality', 'challenge'],
    analytical: ['skepticism', 'curiosity', 'contrarian', 'patience', 'evidencePreference', 'adaptability', 'decisiveness'],
    sources: Object.entries(AGENT_INFORMATION_SOURCES).map(([id, source]) => ({
      id, tools: [...source.tools]
    })),
    presets: {
      balanced: configurationFromPreset('balanced'),
      skeptical: configurationFromPreset('skeptical'),
      exploratory: configurationFromPreset('exploratory')
    }
  }
}

export function configurationFromPreset(preset, base = null) {
  const selected = PERSONALITY_PRESETS[preset]
  if (!selected) throw new Error('Invalid agent configuration preset')
  const sources = base?.sources || ['news', 'filings']
  const tools = base?.tools || ['get_research_evidence']
  return validateAgentConfiguration({
    sources, tools, personality: selected.personality, methodology: selected.methodology
  }, { requirePersonality: true })
}

export async function informationAccessForBot(bot, prismaClient) {
  const id = bot?.config?.configurationVersionId
  if (!id) return null
  const row = await prismaClient.agentConfigurationVersion.findUnique({
    where: { id },
    include: { partner: { select: { userId: true } } }
  })
  if (!row?.partner) throw new Error('AI configuration version missing')
  if (!canReadConfiguration(bot.userId, row.partner.userId)) {
    throw new Error('AI configuration ownership mismatch')
  }
  return validateAgentConfiguration(row.content)
}
