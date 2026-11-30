/**
 * Suggest a configuration edit from plain language.
 * Nothing here writes a version or touches conversation history.
 */
import { AGENT_INFORMATION_SOURCES } from './agentInformationCatalog.js'
import { configurationFromPreset, validateAgentConfiguration } from './agentConfiguration.js'

const LEVEL_UP = { low: 'medium', medium: 'high', high: 'high' }
const LEVEL_DOWN = { high: 'medium', medium: 'low', low: 'low' }
const TRAITS = [
  ['skepticism', /skeptic/i, 'analytical'],
  ['curiosity', /curios/i, 'analytical'],
  ['contrarian', /contrarian/i, 'analytical'],
  ['patience', /patient|patience/i, 'analytical'],
  ['adaptability', /adaptab/i, 'analytical'],
  ['decisiveness', /decisiv/i, 'analytical'],
  ['verbosity', /verbos/i, 'conversational'],
  ['humor', /humor|humour/i, 'conversational'],
  ['assertiveness', /assertiv/i, 'conversational'],
  ['technicality', /technical/i, 'conversational'],
  ['challenge', /challeng/i, 'conversational']
]
const SOURCES = [
  ['engine market', 'engine_market'],
  ['price history', 'price_history'],
  ['screening', 'screening_snapshot'],
  ['discovery', 'engine_discovery'],
  ['forecast', 'engine_forecast'],
  ['related', 'engine_related'],
  ['history', 'engine_history'],
  ['filings', 'filings'],
  ['portfolio', 'portfolio'],
  ['news', 'news']
]

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function note(changes, label, from, to) {
  if (from === to) return
  changes.push({ label, from, to })
}

function grantedTools(sources) {
  const tools = new Set()
  for (const sourceId of sources) {
    for (const toolId of AGENT_INFORMATION_SOURCES[sourceId].tools) tools.add(toolId)
  }
  return [...tools]
}

export function proposeConfigurationChange(text, current) {
  const message = String(text ?? '')
  const base = current?.personality
    ? clone(current)
    : clone(configurationFromPreset('balanced'))
  const changes = []
  for (const [field, pattern, group] of TRAITS) {
    const more = new RegExp(`(?:more|higher|increase)\\s+(?:\\w+\\s+){0,3}(?:${pattern.source})`, 'i').test(message)
    const less = new RegExp(`(?:less|lower|decrease)\\s+(?:\\w+\\s+){0,3}(?:${pattern.source})`, 'i').test(message)
    if (!more && !less) continue
    const from = base.personality[group][field]
    const to = (more ? LEVEL_UP : LEVEL_DOWN)[from]
    note(changes, field, from, to)
    base.personality[group][field] = to
  }
  const tone = message.match(/\btone\s+(formal|plain|direct)\b/i)
  if (tone) {
    note(changes, 'tone', base.personality.conversational.tone, tone[1].toLowerCase())
    base.personality.conversational.tone = tone[1].toLowerCase()
  }
  const evidence = message.match(/\bevidence(?:\s+preference)?\s+(primary|balanced|contrarian)\b/i)
  if (evidence) {
    note(changes, 'evidencePreference', base.personality.analytical.evidencePreference, evidence[1].toLowerCase())
    base.personality.analytical.evidencePreference = evidence[1].toLowerCase()
  }
  const outlook = message.match(/\b(?:outlook|methodology)\s+(evidence first|hypothesis seeking|contradiction seeking)\b/i)
  if (outlook) {
    const methodology = outlook[1].toLowerCase().replace(' ', '_')
    note(changes, 'methodology', base.methodology, methodology)
    base.methodology = methodology
  }
  for (const [phrase, sourceId] of SOURCES) {
    const add = new RegExp(`\\b(?:add|use|include)\\s+${phrase}\\b`, 'i').test(message)
    const remove = new RegExp(`\\b(?:remove|drop|stop using)\\s+${phrase}\\b`, 'i').test(message)
    if (add && !base.sources.includes(sourceId)) {
      base.sources.push(sourceId)
      note(changes, 'sources', 'added', sourceId)
    }
    if (remove && base.sources.includes(sourceId) && base.sources.length > 1) {
      base.sources = base.sources.filter(id => id !== sourceId)
      note(changes, 'sources', 'removed', sourceId)
    }
  }
  if (!changes.length) return null
  base.tools = grantedTools(base.sources)
  return {
    configuration: validateAgentConfiguration(base, { requirePersonality: true }),
    changes,
    executesAutomatically: false
  }
}
