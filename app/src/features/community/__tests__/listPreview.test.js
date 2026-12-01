import { describe, expect, it } from 'vitest'
import { companyName, previewLines, withWeights } from '../listPreview'

describe('published list preview', () => {
  it('weights buys and sells separately', () => {
    const lines = withWeights([
      { symbol: 'SPY', side: 'buy', amount: 3000 },
      { symbol: 'QQQ', side: 'buy', amount: 1000 },
      { symbol: 'AAPL', side: 'sell', amount: 500 }
    ])
    expect(lines.map(line => line.weight)).toEqual([75, 25, 100])
    expect(companyName('SPY')).toBe('SPDR S&P 500 ETF')
    expect(companyName('UNKNOWN')).toBe('—')
  })

  it('caps a preview at cash and the order limit without changing the proposal', () => {
    const proposal = [{ symbol: 'SPY', side: 'buy', amount: 4000 }]
    const preview = previewLines(proposal, { cash: 90000, positions: [], orderCap: 2000 })
    expect(preview).toEqual([{ symbol: 'SPY', side: 'buy', amount: 2000 }])
    expect(proposal[0].amount).toBe(4000)
  })

  it('limits a sale to shares already held', () => {
    const preview = previewLines(
      [{ symbol: 'AAPL', side: 'sell', amount: 1500 }],
      { cash: 90000, positions: [{ symbol: 'AAPL', marketValue: 400 }], orderCap: 2000 }
    )
    expect(preview[0].amount).toBe(400)
  })
})