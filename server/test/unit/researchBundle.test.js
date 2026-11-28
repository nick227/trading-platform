import { describe, expect, it, vi } from 'vitest'
import { createAiBotDefinitionRegistry, VANILLA_AI_STOCK_TRADER_AGENT_DEFINITION } from '../../src/services/ai/botDefinitions.js'
import { buildRecordedAiEvaluationArm } from '../../src/services/ai/aiBotEvaluationLab.js'
import { buildResearchBundle, replayStoredResearchCycle } from '../../src/services/ai/researchBundle.js'

const snapshot = {
  asOfSession: '2026-11-20',
  fingerprint: 'a'.repeat(64),
  context: {
    market: { asOf: '2026-11-20' },
    portfolio: { asOf: '2026-11-20' }
  },
  evidence: { records: [{ sourceId: 'filings', id: 'aapl-10q', availableAt: '2026-11-20T12:00:00Z' }] }
}
const decision = {
  asOfSession: '2026-11-20',
  actionable: [{ symbol: 'AAPL', action: 'BUY', targetAllocationPct: 0.1 }]
}
const sessions = [
  { date: '2026-11-20', prices: { AAPL: { open: 100, close: 100 } } },
  { date: '2026-11-23', prices: { AAPL: { open: 110, close: 110 } } }
]

function bundle(overrides = {}) {
  return buildResearchBundle({
    definitionId: 'tmpl_ai_stock_trader',
    definitionVersion: '2.0.0',
    promptVersion: '1.0.0',
    provider: 'openai',
    requestedModel: 'gpt-4o-mini',
    returnedModel: 'gpt-4o-mini-2024-07-18',
    snapshot,
    toolExchanges: [{ toolId: 'get_stock_metrics', request: { symbol: 'AAPL' }, response: { price: 100 } }],
    decision,
    ...overrides
  })
}

describe('research bundle', () => {
  it('replays the stored definition after a newer version is registered', () => {
    const provider = { completeStructured: vi.fn() }
    const registry = createAiBotDefinitionRegistry([
      VANILLA_AI_STOCK_TRADER_AGENT_DEFINITION,
      { ...VANILLA_AI_STOCK_TRADER_AGENT_DEFINITION, version: '3.0.0' }
    ])
    const event = {
      id: 'req_stock_recorded',
      metadata: { status: 'completed', researchBundle: bundle() }
    }
    const replay = replayStoredResearchCycle(event, registry)
    expect(provider.completeStructured).not.toHaveBeenCalled()
    expect(replay.definitionVersion).toBe('2.0.0')
    expect(replay.definition.version).toBe('2.0.0')
    expect(replay.definition.version).not.toBe(registry.get('tmpl_ai_stock_trader', '3.0.0').version)
    expect(replay.decision.actionable[0].action).toBe('BUY')
    expect(replay.evidenceReferences[0]).toEqual({
      source: 'filings', sourceItemId: 'aapl-10q', asOf: '2026-11-20T12:00:00Z'
    })
    expect(replay.toolExchanges[0].response).toEqual({ price: 100 })
  })

  it('stores a failed cycle version without a decision', () => {
    const failed = bundle({ decision: null, returnedModel: null, failure: 'OpenAI API returned HTTP 429' })
    expect(failed.decision).toBeNull()
    expect(failed.failure).toMatch(/429/)
    expect(failed.definitionVersion).toBe('2.0.0')
    expect(failed.promptVersion).toBe('1.0.0')
  })

  it('keeps the recorded decision when the event decision was replaced', () => {
    const event = {
      id: 'req_stock_recorded_1', botId: 'bot-1', type: 'decision_made',
      createdAt: '2026-11-20T22:00:00.000Z',
      metadata: {
        status: 'completed',
        fingerprint: 'b'.repeat(64),
        definitionVersion: '3.0.0',
        decision: { asOfSession: '2026-11-20', actionable: [{ symbol: 'AAPL', action: 'HOLD' }] },
        researchBundle: bundle()
      }
    }
    const arm = buildRecordedAiEvaluationArm({ id: 'recorded', botId: 'bot-1', events: [event], sessions })
    expect(arm.signals[0]).toMatchObject({
      action: 'BUY', definitionVersion: '2.0.0', promptVersion: '1.0.0'
    })
  })
})
