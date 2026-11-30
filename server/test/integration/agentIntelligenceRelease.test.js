import { describe, it, expect, vi } from 'vitest'
import { executeQueuedResearch } from '../../src/services/researchPartner/researchExecution.js'
import { validateResearchReport } from '../../src/services/researchPartner/researchSession.js'
import { runToolGuidedStockResearch } from '../../src/services/ai/stockTraderReasoningAgent.js'
import { createDefaultAiResearchTools } from '../../src/services/ai/researchToolGateway.js'

const mandate = { objective: 'Test persistence of relative strength', interests: [], watchlist: ['AAPL'], hypotheses: [], exclusions: [], preferences: { horizon: 'medium', researchDepth: 'standard' } }
const configuration = { sources: ['engine_market'], tools: ['get_engine_market'], methodology: 'contradiction_seeking' }
const request = { toolId: 'get_engine_market', args: { symbol: 'AAPL' }, question: 'Has relative strength reversed?', purpose: 'challenge' }

describe('Intelligence release acceptance', () => {
  it('carries a conclusion, confidence, observed outcome and revised assumption across completed research sessions', async () => {
    let now = new Date('2026-11-18T23:00:00Z'), phase = 0, priorId
    const sessions = [], theses = new Map(), assessments = []
    const db = {
      researchSession: { updateMany: vi.fn(async () => ({ count: 1 })), findMany: vi.fn(async () => [...sessions].reverse()),
        update: vi.fn(async ({ where, data }) => { sessions.push({ id: where.id, partnerId: 'p', viewerUserId: null, question: 'Does relative strength persist?', ...data }); return data }) },
      researchMessage: { create: vi.fn() },
      researchThesis: { findMany: vi.fn(async () => [...theses.values()].map(t => ({ ...t, assessments: assessments.filter(a => a.thesisId === t.id) }))),
        findUnique: vi.fn(async ({ where }) => theses.get(where.id) || null),
        create: vi.fn(async ({ data }) => { theses.set(data.id, { ...data, createdAt: new Date(now) }); return data }) },
      researchThesisAssessment: { create: vi.fn(async ({ data }) => { assessments.push({ ...data, recordedAt: new Date(now) }); return data }) }
    }
    db.$transaction = fn => fn(db)
    const governor = { reserve: vi.fn(async () => ({ id: 'reservation' })), settle: vi.fn(async () => ({ settled: true })) }
    const engine = { getMarketResearchContext: vi.fn(async (symbol, asOfSession) => ({ contract: 'alpha-engine-market-research/v1', symbol, asOfSession, status: 'available', metrics: { entry_price: phase ? 90 : 100 }, benchmarks: {} })),
      getSessionClose: vi.fn(async (_, session) => ({ session, close: session === '2026-11-18' ? 100 : 90 })) }
    const evidenceCollector = vi.fn()
    const provider = { completeStructured: vi.fn(async ({ systemPrompt, userPrompt }) => {
      if (systemPrompt.includes('Choose at most')) return { structured: { focus: 'Challenge persistence', requests: [request] }, usage: { prompt_tokens: 20, completion_tokens: 30 } }
      const prompt = JSON.parse(userPrompt)
      if (phase) {
        expect(prompt.priorConclusions.history[0].findings[0]).toMatchObject({ confidence: 0.7, observedOutcome: { status: 'observed', priceChangePct: -10 } })
        expect(prompt.priorConclusions.history[0].analyticalReview.hypotheses[0].id).toBe(priorId)
      }
      return { usage: { prompt_tokens: 50, completion_tokens: 100 }, structured: {
        summary: phase ? 'The price observation challenges persistence, not a business explanation.' : 'Persistence remains a testable hypothesis.',
        findings: [{ claim: 'Observe AAPL price behavior', assessment: 'supported', reasoning: 'Dated engine observation', evidenceIds: ['tool:0'], symbol: 'AAPL', horizonCalendarDays: 7, confidence: 0.7 }], uncertainties: [], followUpQuestions: [],
        analyticalReview: { hypotheses: [{ ...(phase ? { id: priorId } : {}), statement: 'Price strength persists', status: phase ? 'challenged' : 'active', confidence: phase ? 0.3 : 0.7,
          assumptions: ['Price remains above the original close'], invalidatedAssumptions: phase ? ['Price remains above the original close'] : [],
          invalidationCondition: 'The next observation falls below the original close', reason: phase ? 'The dated price observation contradicts persistence' : 'Track future persistence', evidenceIds: ['tool:0'] }] } } }
    }) }
    const run = sessionId => executeQueuedResearch({ db, governor, provider, evidenceCollector, env: {}, billedUserId: 'u', partnerId: 'p', session: { id: sessionId, viewerUserId: null, question: 'Challenge persistence', mandateVersion: 1, configurationVersionId: 'cfg' }, engine, clock: () => now,
      loadContext: async () => ({ mandateContent: mandate, configurationContent: configuration, validateReport: validateResearchReport }) })
    const first = await run('s1')
    priorId = first.analyticalReview.hypotheses[0].id
    phase = 1; now = new Date('2026-11-25T23:00:00Z')
    const second = await run('s2')
    expect(second.analyticalReview.hypotheses[0].status).toBe('challenged')
    expect(first.analyticalReview.hypotheses[0].status).toBe('active')
    expect(theses.size).toBe(1)
    expect(assessments.map(a => a.assessment)).toEqual(['active','challenged'])
    expect(second.memorySessionIds).toEqual(['s1'])
    expect(second.investigation.usage.calls).toBe(1)
    expect(second.usageCalls).toHaveLength(2)
    expect(governor.reserve).toHaveBeenCalledTimes(4)
    expect(governor.settle).toHaveBeenCalledTimes(4)
    expect(evidenceCollector).not.toHaveBeenCalled()
  })

  it('uses only requested evidence, omits bodies from planning, and handles Momentum text prompts through the same loop', async () => {
    const snapshot = { asOfSession: '2026-11-25', context: { market: { data: { shortlist: [{ symbol: 'AAPL', eligible: true, inUniverse: true, indicators: { largeUnusedField: 'not-in-planning' } }] } }, portfolio: { data: { positions: [] } } } }
    const loader = vi.fn(async sourceId => ({ records: [{ id: 'news:1', sourceId, content: 'Evidence selected for this question' }] }))
    const invokeModel = vi.fn(async ({ phase, userPrompt }) => {
      if (phase === 'plan') {
        expect(userPrompt).not.toContain('not-in-planning')
        expect(loader).not.toHaveBeenCalled()
        return { structured: { requests: [{ toolId: 'get_research_evidence', args: { sourceId: 'news', symbol: 'AAPL' }, purpose: 'verify', question: 'What was reported for AAPL?' }] } }
      }
      expect(userPrompt.match(/Evidence selected for this question/g)).toHaveLength(1)
      expect(userPrompt).toContain('Momentum technical snapshot')
      return { structured: { decisions: [] } }
    })
    const result = await runToolGuidedStockResearch({ snapshot, definition: { researchMode: 'tool_guided', maxModelCalls: 2, researchTools: ['get_research_evidence'], tokenBudget: 500 },
      invokeModel, evidenceLoader: loader, allowedEvidenceSources: ['news'], toolRegistry: createDefaultAiResearchTools(), decisionPrompts: { systemPrompt: 'Technical decisions only', userPrompt: 'Momentum technical snapshot' } })
    expect(loader).toHaveBeenCalledExactlyOnceWith('news','AAPL')
    expect(result.investigation.providerCalls).toBe(2)
    expect(result.investigation.results[0].question).toBe('What was reported for AAPL?')
  })
})

it('runs a published configuration without reading or writing owner analytical memory', async () => {
  const db = { researchSession: { updateMany: vi.fn(async () => ({ count: 1 })), update: vi.fn(), findMany: vi.fn(() => { throw new Error('owner history must not be read') }) },
    researchThesis: { findMany: vi.fn(() => { throw new Error('owner hypotheses must not be read') }), create: vi.fn() }, researchMessage: { create: vi.fn() } }
  db.$transaction = fn => fn(db)
  const provider = { completeStructured: vi.fn(async ({ systemPrompt, userPrompt }) => {
    expect(userPrompt).not.toContain('OWNER_SECRET')
    if (systemPrompt.includes('Choose at most')) return { structured: { requests: [] }, usage: {} }
    expect(JSON.parse(userPrompt).priorConclusions.history).toEqual([])
    return { structured: { summary: 'No independent evidence retrieved', findings: [], uncertainties: [], followUpQuestions: [] }, usage: {} }
  }) }
  const report = await executeQueuedResearch({ db, provider, governor: { reserve: async () => ({}), settle: async () => ({ settled: true }) },
    evidenceCollector: vi.fn(), billedUserId: 'viewer', partnerId: 'p', audience: 'viewer',
    session: { id: 'viewer-session', viewerUserId: 'viewer', question: 'Study the published claim', mandateVersion: 1 },
    loadContext: async () => ({ mandateContent: mandate, configurationContent: configuration, validateReport: validateResearchReport }),
    clock: () => new Date('2026-11-25T23:00:00Z') })
  expect(report.memorySessionIds).toEqual([])
  expect(provider.completeStructured).toHaveBeenCalledTimes(2)
  expect(db.researchSession.findMany).not.toHaveBeenCalled()
  expect(db.researchThesis.findMany).not.toHaveBeenCalled()
  expect(db.researchThesis.create).not.toHaveBeenCalled()
})
