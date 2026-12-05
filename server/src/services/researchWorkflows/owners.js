/**
 * Who a research session belongs to. The same longitudinal workflow (agenda, investigation,
 * horizon outlooks, self-evaluation, corrections, history) serves two kinds of ledger owner:
 *
 *  - platform_agent: one of the eight AI personalities. Public findings, cross-agent debate,
 *    research requests and the Alpha Engine laboratory.
 *  - research_partner: a user's configurable Research Partner. Its mandate supplies the method,
 *    watch list and horizons; everything stays private to its owner; it reads the personalities'
 *    published findings and peer theses as context but never writes into their ledgers; its model
 *    calls are billed to the owner's Research Partner budget.
 *
 * Both read Alpha Engine only through the consolidated evidence gateway.
 */
import { getMethodology } from '../researchLedger/methodologies.js'
import { voiceOf, voiceText } from '../researchLedger/voices.js'
import { getPersonalityByHandle } from '../community/personalityRoster.js'
import { OUTLOOK_FOCUS } from './horizons.js'
import { rotate, workflowFor } from './workflows.js'

export function agentProfile(handle) {
  const methodology = getMethodology(handle)
  const persona = getPersonalityByHandle(handle)
  const workflow = workflowFor(handle)
  if (!workflow || !methodology || !persona) return null
  return {
    ownerKind: 'platform_agent', ownerId: handle, persona, methodology, workflow,
    intro: `You are ${persona.name}, a TradeLoom research agent. Personality: ${persona.personality}. Mandate: ${persona.mandate}`,
    voice: voiceOf(handle), voiceText: voiceText(handle), focus: OUTLOOK_FOCUS[handle] ?? {},
    collaborate: true, lab: true, challengeLimit: methodology.mentality === 'skeptic' ? 2 : 1, publicFindings: true,
    botId: handle, userId: persona.userId, usageBotId: handle, jobPrefix: ''
  }
}

const PARTNER_HORIZONS = Object.freeze({
  short: ['weekly', 'monthly'],
  medium: ['monthly', 'quarterly'],
  long: ['quarterly', 'annual']
})
const PARTNER_DAYS = Object.freeze({ brief: ['mon'], standard: ['mon', 'thu'], deep: ['mon', 'wed', 'fri'] })
const HORIZON_FOCUS = Object.freeze({
  weekly: 'What the coming week means for the mandate: events on the watch list and the measurable expectation for each.',
  monthly: 'Where the mandate objective stands this month, and which of the owner\'s hypotheses the evidence moves.',
  quarterly: 'The quarter ahead for the watch list: what must happen for the objective, and the signposts against it.',
  annual: 'The year ahead for the mandate: the base case, the main risk, and the evidence that would change it.'
})

/**
 * A Research Partner as a ledger owner. `mandate` is the validated current mandate content.
 * The owner's hypotheses are research input to test, never conclusions.
 */
export function partnerProfile(partner, mandate) {
  const exclusions = new Set(mandate.exclusions ?? [])
  const symbols = (mandate.watchlist ?? []).filter(s => !exclusions.has(s))
  const horizon = mandate.preferences?.horizon ?? 'medium'
  const depth = mandate.preferences?.researchDepth ?? 'standard'
  const hypotheses = mandate.hypotheses ?? []
  const methodology = {
    name: `${partner.name}'s mandate`, approach: mandate.objective,
    mentalityLabel: 'Owner-directed research partner', horizonLabel: { short: 'weeks to a month', medium: 'months to a quarter', long: 'quarters to years' }[horizon],
    thesisRequires: ['a statement tied to the mandate objective', 'cited evidence for and against', 'observable invalidation conditions'],
    selfEvaluation: horizon === 'long' ? 'Quarterly: compare conclusions with outcomes and with the owner\'s hypotheses.' : 'Monthly: compare conclusions with outcomes and with the owner\'s hypotheses.',
    mentality: 'partner'
  }
  const workflow = {
    id: 'partner_mandate',
    days: PARTNER_DAYS[depth] ?? PARTNER_DAYS.standard,
    evidence: (u, s) => ({
      knowledge: [{ category: 'directional_hypothesis' }, { category: 'price_range' }],
      regime: ['SPY', ...rotate(u.filter(x => x !== 'SPY'), s, 2, partner.id)],
      context: rotate(u, s, 3, `${partner.id}:context`),
      filings: rotate(u, s, 2, `${partner.id}:filings`)
    }),
    steps: [
      'Work toward the mandate objective: say what the evidence establishes for it and what it does not.',
      'Test the owner\'s hypotheses against the evidence; record each as a thesis or question, and say plainly when evidence contradicts one.',
      'Keep dated watch items for earnings and macro events on the watch list, with checkable expectations.',
      'Use the AI personalities\' published findings as context, and note where your evidence agrees or disagrees with them.'
    ],
    finding: 'Publish what the cited evidence establishes for the mandate objective or one of the owner\'s hypotheses.',
    must: 'Keep at most two open theses, each tied to the mandate objective, with invalidation conditions.'
  }
  const voiceLines = [
    mandate.interests?.length ? `The owner is interested in: ${mandate.interests.join('; ')}.` : null,
    hypotheses.length ? `The owner's hypotheses to test (input, not conclusions): ${hypotheses.join(' | ')}` : null,
    exclusions.size ? `Never research: ${[...exclusions].join(', ')}.` : null,
    `Depth: ${depth}. Write for the owner: plain, specific, and honest about what the evidence does not show.`
  ].filter(Boolean)
  return {
    ownerKind: 'research_partner', ownerId: partner.id,
    persona: { name: partner.name, symbols, userId: partner.userId },
    methodology, workflow,
    intro: `You are ${partner.name}, a private TradeLoom Research Partner working for one owner. Mandate objective: ${mandate.objective}`,
    voice: null, voiceText: voiceLines.join('\n'),
    focus: Object.fromEntries(PARTNER_HORIZONS[horizon].map(h => [h, HORIZON_FOCUS[h]])),
    collaborate: false, lab: false, challengeLimit: 0, publicFindings: false,
    botId: `research:${partner.id}`, userId: partner.userId, usageBotId: `research:${partner.id}`, jobPrefix: 'ledger:'
  }
}
