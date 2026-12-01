import { describe, expect, it } from 'vitest'
import { DEFAULT_TRADABLE_SYMBOLS } from '../../src/services/simulationService.js'
import { searchCatalog } from '../../src/services/securities/securityCatalog.js'
import { listDirectory, orderRows, pageRows, scheduledCoreSymbols } from '../../src/services/securities/stockDirectory.js'

const CORE = [
  { symbol: 'SPY', name: 'SPDR S&P 500 ETF', kind: 'etf', priority: 1 },
  { symbol: 'QQQ', name: 'Invesco QQQ Trust', kind: 'etf', priority: 2 },
  { symbol: 'AAPL', name: 'Apple Inc.', kind: 'stock', priority: 3 }
]

function dbFor(core = CORE) {
  return {
    coreSecurity: { findMany: async () => core },
    liveQuote: { findMany: async ({ where }) => where.ticker.in.map(ticker => ({ ticker, last: 10, changePct: 1, updatedAt: '2026-11-25T00:00:00.000Z' })) },
    prediction: { findMany: async () => [{ ticker: 'SPY', direction: 'bullish', confidence: 0.5, createdAt: '2026-11-25T00:00:00.000Z' }] }
  }
}

describe('stock directory', () => {
  it('serves the core ETFs from stored rows and one quote read', async () => {
    const calls = []
    const db = dbFor()
    db.liveQuote.findMany = async args => { calls.push(args); return dbFor().liveQuote.findMany(args) }
    const page = await listDirectory({ group: 'etf' }, { db })
    expect(page.items.map(item => item.symbol)).toEqual(['SPY', 'QQQ'])
    expect(page.items[0].price).toBe(10)
    expect(page.items[0].sector).toBe('Index & Macro ETF')
    expect(page.items[0].research.direction).toBe('bullish')
    expect(calls).toHaveLength(1)
    expect(calls[0].where.ticker.in).toEqual(['SPY', 'QQQ'])
  })

  it('searches the catalog without reading the core universe', async () => {
    let coreReads = 0
    const db = dbFor()
    db.coreSecurity.findMany = async () => { coreReads += 1; return CORE }
    const page = await listDirectory({ q: 'apple' }, { db })
    expect(page.group).toBe('search')
    expect(page.items.map(item => item.symbol)).toEqual(['AAPL'])
    expect(page.items[0].name).toBe('Apple Inc.')
    expect(coreReads).toBe(0)
    expect(searchCatalog('apple').some(entry => entry.symbol === 'AAPL')).toBe(true)
  })

  it('keeps the scheduled universe aligned with the paper symbols when the table is empty', async () => {
    expect(CORE.map(row => row.symbol).every(symbol => DEFAULT_TRADABLE_SYMBOLS.includes(symbol))).toBe(true)
    await expect(scheduledCoreSymbols({ coreSecurity: { findMany: async () => { throw new Error('missing') } } })).resolves.toEqual(DEFAULT_TRADABLE_SYMBOLS)
    const quotes = new Map([['AAPL', { last: 2 }], ['SPY', { last: 1 }]])
    const ordered = orderRows(CORE, quotes, 'price', 'desc')
    expect(pageRows(ordered, 1, 2).items.map(row => row.symbol)).toEqual(['AAPL', 'SPY'])
  })
})

it('does not present legacy write time as a verified quote observation', async () => {
  const page = await listDirectory({ group: 'etf' }, { db: dbFor() })
  expect(page.items[0]).toMatchObject({ quoteAsOf: null, observedAt: null, freshness: 'unknown' })
})
