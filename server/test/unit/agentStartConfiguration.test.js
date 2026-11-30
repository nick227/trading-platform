import { describe, expect, it } from 'vitest'
import { validateAgentConfiguration } from '../../src/services/ai/agentConfiguration.js'

const start = {
  sources: ['price_history', 'filings'],
  tools: ['get_historical_prices', 'get_research_evidence'],
  methodology: 'hypothesis_seeking',
  starter: 'momentum-ai',
  assets: { kind: 'spy', symbols: ['SPY'] },
  aggressiveness: 5,
  riskTolerance: 3
}

describe('agent start configuration', () => {
  it('keeps the personality, assets, stance, method, and sources on the version', () => {
    const saved = validateAgentConfiguration(start, { requirePersonality: true })
    expect(saved.starter).toBe('momentum-ai')
    expect(saved.assets).toEqual({ kind: 'spy', symbols: ['SPY'] })
    expect(saved.aggressiveness).toBe(5)
    expect(saved.riskTolerance).toBe(3)
    expect(saved.methodology).toBe('hypothesis_seeking')
    expect(saved.sources).toEqual(['filings', 'price_history'])
    expect(saved.personality.analytical.curiosity).toBe('high')
  })

  it('rejects a start that drops one of the choices', () => {
    const { assets, ...partial } = start
    expect(() => validateAgentConfiguration(partial)).toThrow(/configuration/)
    expect(() => validateAgentConfiguration({ ...start, note: 'discarded' })).toThrow(/configuration/)
  })

  it('does not raise the account risk cap from a stored tolerance', () => {
    const saved = validateAgentConfiguration({ ...start, riskTolerance: 9 })
    expect(saved.riskTolerance).toBe(9)
    expect(saved.maxRiskPerTrade).toBeUndefined()
  })
})
