import { describe, it, expect, beforeEach } from 'vitest'
import { searchSymbols, resetAssetCache } from '../../src/v2/symbols.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const ROWS = [
  { symbol: 'AAPL', name: 'Apple Inc. Common Stock', exchange: 'NASDAQ' },
  { symbol: 'APP', name: 'AppLovin Corporation', exchange: 'NASDAQ' },
  { symbol: 'APLE', name: 'Apple Hospitality REIT', exchange: 'NYSE' },
  { symbol: 'COIN', name: 'Coinbase Global', exchange: 'NASDAQ' },
]

describe('symbol search (autocomplete)', () => {
  beforeEach(() => resetAssetCache())

  it('ranks an exact ticker, then ticker prefixes, then company names; caps the list', async () => {
    const db = memoryPrisma()
    const listAssets = async () => ROWS
    const r = await searchSymbols(db, 'app', { listAssets })
    expect(r.map((x) => x.symbol)).toEqual(['APP', 'AAPL', 'APLE'])
    expect(r[0]).toMatchObject({ name: 'AppLovin Corporation', exchange: 'NASDAQ', core: false })
    expect((await searchSymbols(db, 'apple', { listAssets })).map((x) => x.symbol)).toEqual(['AAPL', 'APLE'])
    expect(await searchSymbols(db, '  ', { listAssets })).toEqual([])
    expect((await searchSymbols(db, 'a', { listAssets, limit: 2 })).length).toBe(2)
  })

  it('works with no Alpaca keys from the core desk tickers', async () => {
    const db = memoryPrisma()
    const r = await searchSymbols(db, 'nvid')
    expect(r).toEqual([{ symbol: 'NVDA', name: 'NVIDIA Corporation', exchange: null, core: true }])
  })
})
