import { describe, expect, it, vi } from 'vitest'
import { executeAiStrategyCycle, PLATFORM_BOT_ID, PLATFORM_PORTFOLIO_ID, PLATFORM_USER_ID } from '../../src/services/ai/aiBotService.js'

describe('Momentum shared intelligence integration', () => {
  it('uses pinned research tools, preserves prior HOLD reasoning and caches the validated hypothesis state', async () => {
    const session = '2026-11-25'
    const bot = { id: PLATFORM_BOT_ID, userId: PLATFORM_USER_ID, portfolioId: PLATFORM_PORTFOLIO_ID, enabled: true, config: { configurationVersionId: 'cfg', model: 'gpt-4o-mini', allocatedAmount: 10000 } }
    const prior = { id: 'prior', botId: bot.id, type: 'decision_made', createdAt: new Date('2026-11-18T23:00:00Z'), metadata: { researchBundle: { decision: { asOfSession: '2026-11-18', symbolEvaluations: [{ symbol: 'AAPL', action: 'HOLD', confidence: 0.6, thesis: 'Wait for relative-strength evidence' }] } } } }
    const events = new Map()
    const db = {
      user: { findUnique: vi.fn(async () => ({ id: PLATFORM_USER_ID })) },
      portfolio: { findUnique: vi.fn(async () => ({ id: PLATFORM_PORTFOLIO_ID, environment: 'internal_sim' })) },
      bot: { findUnique: vi.fn(async () => bot) },
      execution: { findMany: vi.fn(async () => []) },
      agentConfigurationVersion: { findUnique: vi.fn(async () => ({ partner: { userId: PLATFORM_USER_ID }, content: { sources: ['engine_market'], tools: ['get_engine_market'], methodology: 'contradiction_seeking' } })) },
      botEvent: { findMany: vi.fn(async () => [prior]), findUnique: vi.fn(async ({ where }) => events.get(where.id)),
        create: vi.fn(async ({ data }) => { events.set(data.id, data); return data }),
        updateMany: vi.fn(async ({ where, data }) => { events.set(where.id, { ...events.get(where.id), ...data }); return { count: 1 } }), upsert: vi.fn(async () => ({})) }
    }
    const bars = Array.from({ length: 65 }, (_, i) => [new Date(Date.parse(session) - (64-i)*86400000).toISOString().slice(0,10), 100+i, 102+i, 99+i, 101+i, 100000])
    const engine = { getDailyBars: vi.fn(async () => ({ bars })), getRegime: vi.fn(async () => ({ regime: 'risk_on', asOfSession: session })),
      getSessionClose: vi.fn(async (_, date) => ({ session: date, close: 100 })),
      getMarketResearchContext: vi.fn(async symbol => ({ contract: 'alpha-engine-market-research/v1', symbol, asOfSession: session, status: 'available', metrics: { entry_price: 165 } })) }
    const provider = { completeStructured: vi.fn(async ({ systemPrompt, userPrompt }) => {
      if (systemPrompt.includes('Choose at most')) {
        expect(userPrompt).toContain('Wait for relative-strength evidence')
        return { structured: { requests: [{ toolId: 'get_engine_market', args: { symbol: 'AAPL' }, question: 'Has the technical thesis weakened?', purpose: 'challenge' }] }, usage: { prompt_tokens: 10, completion_tokens: 20 } }
      }
      expect(userPrompt).toContain('HISTORICAL RESEARCH MEMORY')
      expect(userPrompt).toContain('entry_price')
      return { structured: { marketSummary: 'No independent catalyst evidence.', decisions: [{ symbol: 'AAPL', action: 'HOLD', confidence: 0.6, thesis: 'Wait for confirmation', evidence: ['market:AAPL'] }],
        analyticalReview: { hypotheses: [{ statement: 'The observed trend could persist', status: 'active', confidence: 0.6, reason: 'Track the dated observation', invalidationCondition: 'Trend reverses', assumptions: [], evidenceIds: ['tool:0'] }] } }, usage: { prompt_tokens: 30, completion_tokens: 40 } }
    }) }
    const args = { session, prismaClient: db, engine, suppliedProvider: provider, dryRun: true }
    const result = await executeAiStrategyCycle(args)
    expect(result.ok).toBe(true)
    expect(provider.completeStructured).toHaveBeenCalledTimes(2)
    const completed = [...events.values()].find(e => e.type === 'decision_made')
    expect(completed.metadata.usageCalls).toHaveLength(2)
    expect(completed.metadata.researchBundle.snapshot.memory.history[0].decisions[0].action).toBe('HOLD')
    expect(completed.metadata.researchBundle.decision.analyticalReview.hypotheses).toHaveLength(1)
    await executeAiStrategyCycle(args)
    expect(provider.completeStructured).toHaveBeenCalledTimes(2)
  })
})
