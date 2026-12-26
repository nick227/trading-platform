// User-selected stocks: a configurable per-user limit, and one shared research-coverage list for Alpha Engine.
import { describe, it, expect, vi } from 'vitest'
import { userSymbolLimit } from '../../src/v2/settings.js'
import { intradayResearchSymbols, researchCoverageMax, resolveActiveUniverse } from '../../src/services/activeSecurityUniverse.js'

describe('per-user stock limit', () => {
  it('defaults to 10 own stocks and is set on the server only', () => {
    expect(userSymbolLimit({})).toBe(10)
    expect(userSymbolLimit({ V2_MAX_USER_SYMBOLS: '5' })).toBe(5)
    expect(userSymbolLimit({ V2_MAX_USER_SYMBOLS: '999' })).toBe(10) // out of range falls back
    expect(userSymbolLimit({ V2_MAX_USER_SYMBOLS: 'x' })).toBe(10)
  })
})

describe('research coverage list', () => {
  const rows = [
    { userId: 'a', symbol: 'SPY' }, { userId: 'a', symbol: 'PLTR' }, { userId: 'a', symbol: 'brk.b' },
    { userId: 'b', symbol: 'PLTR' }, { userId: 'b', symbol: 'COIN' }, { userId: 'c', symbol: 'PLTR' }, { userId: 'c', symbol: 'COIN' },
  ]
  const db = { userWatchlistItem: { findMany: vi.fn(async () => rows) } }

  it('is one deduplicated list, most-requested first, without the core desk or any user identity, capped', async () => {
    expect(await intradayResearchSymbols(db, { core: ['SPY', 'QQQ'], max: 50 })).toEqual(['PLTR', 'COIN', 'BRK-B'])
    expect(await intradayResearchSymbols(db, { core: ['SPY'], max: 2 })).toEqual(['PLTR', 'COIN'])
    expect(await intradayResearchSymbols(db, { core: [], max: 0 })).toEqual([])
    expect(researchCoverageMax({})).toBe(50)
    expect(researchCoverageMax({ V2_RESEARCH_COVERAGE_MAX: '20' })).toBe(20)
  })

  it("daily coverage includes desk users' stocks as watchlist coverage", async () => {
    const empty = { findMany: async () => [] }
    const full = {
      portfolio: empty, positionLot: empty, bot: empty, securityWatchlist: empty, researchPaperActivation: empty,
      coreSecurity: { findMany: async () => [{ symbol: 'SPY' }] },
      userWatchlistItem: { findMany: async () => [{ symbol: 'PLTR' }] },
    }
    const universe = await resolveActiveUniverse(full, [])
    expect(universe.find((r) => r.ticker === 'PLTR')).toMatchObject({ watchlists: true, core: false })
  })
})
