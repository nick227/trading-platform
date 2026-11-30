/**
 * AgentConfigurationVersion content.
 * Sources and tools stay selectable. Personality is data on the same row.
 */
import { AGENT_INFORMATION_SOURCES, resolveInformationAccess } from './agentInformationCatalog.js'
import { PERSONALITY_PRESETS, validateMethodology, validatePersonality } from './agentPersonality.js'

const CONTENT_KEYS = ['sources', 'tools', 'personality', 'methodology']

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
  const access = resolveInformationAccess(content)
  const personality = content.personality ? validatePersonality(content.personality) : null
  if (requirePersonality && !personality) throw new Error('Invalid agent configuration personality')
  const methodology = content.methodology ? validateMethodology(content.methodology) : 'evidence_first'
  return Object.freeze({
    sources: access.sources,
    tools: access.tools,
    personality,
    methodology
  })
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
