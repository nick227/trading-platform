import { describe, expect, it, vi } from 'vitest'
import { createDefaultAiResearchTools } from '../../src/services/ai/researchToolGateway.js'
import { validateStockTraderDecision } from '../../src/services/ai/strategies/stockTraderDecision.js'

function context() {
  return { asOfSession: '2026-11-25', screening: { shortlist: [{ symbol: 'AAPL', eligible: true, inUniverse: true }] },
    portfolio: { positions: [] }, engine: { getMarketResearchContext: vi.fn(async (symbol, asOfSession) => ({
      contract: 'alpha-engine-market-research/v1', symbol, asOfSession, status: 'available',
      metrics: { return_30d: .05 }, relativeReturns: { rel_return_30d_vs_SPY: .01 }
    })) } }
}
const make = ctx => createDefaultAiResearchTools().createSession({
  permittedTools: ['get_related_assets', 'get_historical_behavior', 'get_statistical_forecast'], context: ctx
})

describe('Bounded investigation outside the trading shortlist', () => {
  it('allows peer market research without allowing a peer BUY or changing the original universe', async () => {
    const ctx = context(), session = make(ctx)
    await expect(session.execute('get_historical_behavior', { symbol: 'MSFT' })).rejects.toThrow()
    const peers = await session.execute('get_related_assets', { symbol: 'AAPL' })
    expect(peers.peers[0]).toMatchObject({ ticker: 'MSFT', relationship: 'same_sector_proxy' })
    expect(peers.historicalMembershipVerified).toBe(false)
    expect(peers.tradeEligibilityChanged).toBe(false)
    const result = await session.execute('get_historical_behavior', { symbol: 'MSFT' })
    expect(result.relativeReturns.rel_return_30d_vs_SPY).toBe(.01)
    expect(ctx.engine.getMarketResearchContext).toHaveBeenCalledWith('MSFT', '2026-11-25')
    expect(ctx.screening.shortlist.map(r => r.symbol)).toEqual(['AAPL'])
    expect(() => validateStockTraderDecision({ decisions: [{ symbol: 'MSFT', action: 'BUY' }] }, {
      context: { market: { data: ctx.screening }, portfolio: { data: ctx.portfolio } }
    })).toThrow(/unsupported/)
  })

  it('caps total expansion, respects exclusions and keeps grants within one session', async () => {
    const ctx = { ...context(), researchScope: { maxRelatedSymbols: 2, excludedSymbols: ['MSFT'] } }
    const first = make(ctx)
    const peers = await first.execute('get_related_assets', { symbol: 'AAPL' })
    expect(peers.authorizedResearchSymbols).toHaveLength(2)
    expect(peers.authorizedResearchSymbols).not.toContain('MSFT')
    const peer = peers.authorizedResearchSymbols[0]
    const more = await first.execute('get_related_assets', { symbol: peer })
    expect(more.authorizedResearchSymbols).toHaveLength(2)
    expect(ctx.relatedSymbols).toBeUndefined()
    await expect(make(ctx).execute('get_historical_behavior', { symbol: peer })).rejects.toThrow()
  })

  it('requires a dated forecast response and never silently falls back to current forecasts', async () => {
    const ctx = context()
    ctx.engine.getResearchConsole = vi.fn(async () => ({ latest: { rows: [{ ticker: 'AAPL', median: 999 }] } }))
    const result = await make(ctx).execute('get_statistical_forecast', { symbol: 'AAPL' })
    expect(result).toMatchObject({ status: 'unavailable', reason: 'dated_forecast_contract_required' })
    expect(ctx.engine.getResearchConsole).toHaveBeenCalledWith('forecasts', {
      ticker: 'AAPL', limit: 4, as_of: '2026-11-25T23:59:59.999Z'
    })
  })

  it('rejects mismatched dated market context without falling back to latest stats', async () => {
    const ctx = context()
    ctx.engine.getMarketResearchContext.mockResolvedValue({ contract: 'alpha-engine-market-research/v1',
      status: 'available', symbol: 'AAPL', asOfSession: '2026-11-26' })
    ctx.engine.getStats = vi.fn()
    expect(await make(ctx).execute('get_historical_behavior', { symbol: 'AAPL' }))
      .toMatchObject({ status: 'unavailable' })
    expect(ctx.engine.getStats).not.toHaveBeenCalled()
  })
})
