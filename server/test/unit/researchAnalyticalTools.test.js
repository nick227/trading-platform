import { describe, expect, it } from 'vitest'
import { collectAnalyticalToolEvidence } from '../../src/services/researchPartner/researchAnalyticalTools.js'

const configuration = {
  sources: ['engine_market'],
  tools: ['get_engine_market']
}

describe('research analytical tool evidence', () => {
  it('reads a watchlist symbol through the shared tool gateway', async () => {
    const { records } = await collectAnalyticalToolEvidence({
      configuration,
      requests: [{ toolId: 'get_engine_market', args: { symbol: 'AAPL' }, question: 'Is momentum supported?' }],
      mandate: { watchlist: ['AAPL'], exclusions: [] },
      asOfSession: '2026-11-25',
      engine: {
        getMarketResearchContext: async (symbol, asOfSession) => ({
          contract: 'alpha-engine-market-research/v1', symbol, asOfSession, status: 'available',
          metrics: { entry_price: 100 }
        })
      }
    })
    expect(records[0].id).toBe('tool:0')
    expect(records[0].content).toContain('entry_price')
  })

  it('skips analytical tools the configuration did not select', async () => {
    const { records } = await collectAnalyticalToolEvidence({
      configuration: { sources: ['news'], tools: ['get_research_evidence'] },
      mandate: { watchlist: ['AAPL'] },
      asOfSession: '2026-11-25',
      engine: { getMarketResearchContext: () => { throw new Error('should not be called') } }
    })
    expect(records).toEqual([])
  })
})
