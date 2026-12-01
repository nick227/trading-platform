/** Bounded personality data. The prompt template stays in code. */

const LEVEL = ['low', 'medium', 'high']
const TONE = ['formal', 'plain', 'direct']
const EVIDENCE = ['primary', 'balanced', 'contrarian']
const METHOD = ['evidence_first', 'hypothesis_seeking', 'contradiction_seeking']

function choice(value, allowed, field) {
  if (!allowed.includes(value)) throw new Error('Invalid agent configuration ' + field)
  return value
}

function group(value, fields, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid agent configuration ' + field)
  }
  if (Object.keys(value).some(key => !fields.includes(key))) {
    throw new Error('Invalid agent configuration ' + field)
  }
  return value
}

export function validatePersonality(value) {
  const data = group(value, ['conversational', 'analytical'], 'personality')
  const conversational = group(data.conversational, [
    'tone', 'humor', 'verbosity', 'assertiveness', 'technicality', 'challenge'
  ], 'personality.conversational')
  const analytical = group(data.analytical, [
    'skepticism', 'curiosity', 'contrarian', 'patience', 'evidencePreference',
    'adaptability', 'decisiveness'
  ], 'personality.analytical')
  return Object.freeze({
    conversational: Object.freeze({
      tone: choice(conversational.tone, TONE, 'personality.conversational.tone'),
      humor: choice(conversational.humor, LEVEL, 'personality.conversational.humor'),
      verbosity: choice(conversational.verbosity, LEVEL, 'personality.conversational.verbosity'),
      assertiveness: choice(conversational.assertiveness, LEVEL, 'personality.conversational.assertiveness'),
      technicality: choice(conversational.technicality, LEVEL, 'personality.conversational.technicality'),
      challenge: choice(conversational.challenge, LEVEL, 'personality.conversational.challenge')
    }),
    analytical: Object.freeze({
      skepticism: choice(analytical.skepticism, LEVEL, 'personality.analytical.skepticism'),
      curiosity: choice(analytical.curiosity, LEVEL, 'personality.analytical.curiosity'),
      contrarian: choice(analytical.contrarian, LEVEL, 'personality.analytical.contrarian'),
      patience: choice(analytical.patience, LEVEL, 'personality.analytical.patience'),
      evidencePreference: choice(analytical.evidencePreference, EVIDENCE, 'personality.analytical.evidencePreference'),
      adaptability: choice(analytical.adaptability, LEVEL, 'personality.analytical.adaptability'),
      decisiveness: choice(analytical.decisiveness, LEVEL, 'personality.analytical.decisiveness')
    })
  })
}

export function validateMethodology(value) {
  return choice(value, METHOD, 'methodology')
}

const balanced = {
  conversational: { tone: 'plain', humor: 'low', verbosity: 'medium', assertiveness: 'medium', technicality: 'medium', challenge: 'medium' },
  analytical: { skepticism: 'medium', curiosity: 'medium', contrarian: 'low', patience: 'medium', evidencePreference: 'balanced', adaptability: 'medium', decisiveness: 'medium' }
}

export const PERSONALITY_PRESETS = Object.freeze({
  balanced: Object.freeze({ personality: validatePersonality(balanced), methodology: 'evidence_first' }),
  skeptical: Object.freeze({
    personality: validatePersonality({
      conversational: { ...balanced.conversational, tone: 'direct', challenge: 'high', verbosity: 'low' },
      analytical: { ...balanced.analytical, skepticism: 'high', curiosity: 'low', contrarian: 'high', evidencePreference: 'primary', decisiveness: 'low' }
    }),
    methodology: 'contradiction_seeking'
  }),
  exploratory: Object.freeze({
    personality: validatePersonality({
      conversational: { ...balanced.conversational, challenge: 'low', verbosity: 'high' },
      analytical: { ...balanced.analytical, skepticism: 'low', curiosity: 'high', contrarian: 'low', evidencePreference: 'balanced', adaptability: 'high' }
    }),
    methodology: 'hypothesis_seeking'
  })
})

export function configurationInstructions(content) {
  const lines = []
  const personality = content?.personality
  if (personality) {
    const voice = personality.conversational
    const analysis = personality.analytical
    lines.push(
      'Personality and methodology change emphasis and which questions you pursue.',
      'They do not add facts, waive uncertainty, or allow a citation that was not supplied.',
      `Conversational tone ${voice.tone}, humor ${voice.humor}, verbosity ${voice.verbosity}, assertiveness ${voice.assertiveness}, technicality ${voice.technicality}, challenge ${voice.challenge}.`,
      `Analytical skepticism ${analysis.skepticism}, curiosity ${analysis.curiosity}, contrarian ${analysis.contrarian}, patience ${analysis.patience}, evidence preference ${analysis.evidencePreference}, adaptability ${analysis.adaptability}, decisiveness ${analysis.decisiveness}.`,
      `Methodology ${content.methodology}.`
    )
  }
  if (content?.assets?.symbols?.length) {
    lines.push(`Configured securities: ${content.assets.symbols.join(', ')}. Stay inside this list.`)
  }
  if (Number.isInteger(content?.aggressiveness)) {
    lines.push(`Aggressiveness ${content.aggressiveness} of 9. A higher setting pursues more of the configured questions.`)
  }
  if (Number.isInteger(content?.riskTolerance)) {
    lines.push(`Risk tolerance ${content.riskTolerance} of 9. A higher setting accepts wider uncertainty and never authorizes a trade.`)
  }
  return lines.join(' ')
}

export function assertDistinctAssessments(left, right) {
  if (!left || !right) throw new Error('Both assessments are required')
  if (left.evidenceFingerprint !== right.evidenceFingerprint) throw new Error('Evidence fingerprints differ')
  if (!left.configurationVersionId || left.configurationVersionId === right.configurationVersionId) {
    throw new Error('Configurations were not distinct')
  }
  if (left.mandateVersion !== right.mandateVersion) throw new Error('Mandate versions differ')
  const signature = report => (report.findings || []).map(finding => finding.assessment).join('|') + '|' + report.summary
  if (signature(left) === signature(right)) throw new Error('Assessments were not distinct')
  return true
}
