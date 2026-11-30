import { describe, expect, it, vi } from 'vitest'
import { createResearchSessionService, validateResearchReport } from '../../src/services/researchPartner/researchSession.js'
import { assertDistinctAssessments } from '../../src/services/ai/agentPersonality.js'
import { configurationFromPreset } from '../../src/services/ai/agentConfiguration.js'

const evidence = {
  records: [{
    id: 'news:demand', sourceId: 'news', title: 'Demand note', quality: 'reported',
    content: 'Management reports that demand remains uncertain.',
    publishedAt: '2026-11-25T15:00:00.000Z', availableAt: '2026-11-25T15:00:00.000Z',
    contentHash: 'demand-note'
  }],
  unavailable: [], asOfSession: '2026-11-25', fingerprint: 'evidence-demand-note'
}
const mandate = {
  objective: 'Investigate demand', interests: [], watchlist: ['AAPL'], hypotheses: [],
  preferences: { horizon: 'medium', researchDepth: 'standard' }, exclusions: []
}

function reportFor(assessment, summary, followUpQuestions) {
  return {
    summary,
    findings: [{
      claim: 'Demand direction is not established.',
      assessment,
      reasoning: 'The supplied note says demand remains uncertain.',
      evidenceIds: ['news:demand']
    }],
    uncertainties: ['The note does not quantify demand.'],
    followUpQuestions
  }
}

function serviceFor(configurationVersionId, content) {
  const db = {
    researchPartner: { findFirst: vi.fn().mockResolvedValue({ id: 'p', userId: 'u' }) },
    researchSession: {
      findFirst: vi.fn().mockResolvedValue({
        id: 's-' + configurationVersionId, partnerId: 'p', mandateVersion: 1,
        configurationVersionId, question: 'What does the note support?'
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      update: vi.fn().mockResolvedValue({})
    },
    researchMandateVersion: { findUnique: vi.fn().mockResolvedValue({ content: mandate }) },
    agentConfigurationVersion: { findFirst: vi.fn().mockResolvedValue({ id: configurationVersionId, partnerId: 'p', content }) },
    researchMessage: { create: vi.fn() }
  }
  db.$transaction = vi.fn(fn => fn(db))
  const provider = {
    completeStructured: vi.fn(async ({ systemPrompt }) => {
      if (systemPrompt.includes('investment researcher')) {
        const purpose = systemPrompt.includes('disconfirming')
          ? 'challenge'
          : systemPrompt.includes('distinguishes') ? 'discriminate' : 'verify'
        return {
          structured: {
            focus: 'Check the supplied demand note',
            requests: [{
              toolId: 'get_research_evidence',
              args: { sourceId: 'news', symbol: 'AAPL' },
              question: 'What does the note support?',
              purpose,
              alternative: 'Demand increased',
              expectedObservation: 'A later filing quantifies demand'
            }]
          },
          usage: { prompt_tokens: 10, completion_tokens: 10 }
        }
      }
      return {
        structured: systemPrompt.includes('skepticism high')
          ? reportFor('challenged', 'The note does not establish a demand increase.', [])
          : reportFor('inconclusive', 'The uncertainty is a lead worth investigating.', ['Which later filing quantifies demand?']),
        usage: { prompt_tokens: 20, completion_tokens: 20 }
      }
    })
  }
  const governor = {
    enabled: () => true,
    reserve: vi.fn().mockResolvedValue({ id: 'bill' }),
    settle: vi.fn().mockResolvedValue({ settled: true })
  }
  return createResearchSessionService({
    db, provider, governor, evidenceCollector: async () => evidence
  })
}

describe('identical evidence, two personalities', () => {
  it('stores distinct assessments and the same evidence fingerprint', async () => {
    const skeptical = configurationFromPreset('skeptical')
    const exploratory = configurationFromPreset('exploratory')
    const left = await serviceFor('cfg-skeptical', skeptical).run('u', 'p', 's-cfg-skeptical')
    const right = await serviceFor('cfg-exploratory', exploratory).run('u', 'p', 's-cfg-exploratory')
    expect(assertDistinctAssessments(left, right)).toBe(true)
    expect(left.findings[0].evidenceIds).toEqual(right.findings[0].evidenceIds)
    expect(() => validateResearchReport({
      ...left, findings: [{ ...left.findings[0], evidenceIds: ['invented-by-personality'] }]
    }, evidence.records)).toThrow(/unavailable evidence/)
  })
})
