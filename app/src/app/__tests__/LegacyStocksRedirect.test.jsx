import { describe, expect, it } from 'vitest'
import { resolveLegacyStockDestination } from '../LegacyStocksRedirect'

describe('legacy stock routes', () => {
  it('opens the Stocks directory', () => {
    expect(resolveLegacyStockDestination('')).toBe('/assets')
    expect(resolveLegacyStockDestination('?sector=Technology&theme=momentum')).toBe('/assets?sector=Technology')
  })
  it('opens the company page for a symbol and drops strategy context', () => {
    expect(resolveLegacyStockDestination('?symbol=aapl&strategy=some-template')).toBe('/assets/AAPL')
    expect(resolveLegacyStockDestination('?ticker=msft')).toBe('/assets/MSFT')
  })
})
