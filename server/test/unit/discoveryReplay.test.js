import { describe, expect, it } from 'vitest'
import { AI_STOCK_TRADER_DEFAULTS } from '../../src/services/ai/strategies/aiStockTraderStrategy.js'
import { DEFAULT_TRADABLE_SYMBOLS } from '../../src/services/simulationService.js'
import { replayOfflineDiscovery } from '../../src/services/ai/discoveryReplay.js'

const session = '2026-11-20'
const next = '2026-11-23'

function barsEnding(end, count) {
  const endMs = Date.parse(`${end}T00:00:00Z`)
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(endMs - (count - 1 - index) * 86_400_000).toISOString().slice(0, 10)
    return [date, 100, 101, 99, 100, 200000]
  })
}

function barsStarting(start, count) {
  const startMs = Date.parse(`${start}T00:00:00Z`)
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(startMs + index * 86_400_000).toISOString().slice(0, 10)
    return [date, 100, 101, 99, 100, 200000]
  })
}

function prices(symbols) {
  return Object.fromEntries(symbols.map(symbol => [symbol, { open: 100, close: 101 }]))
}

describe('offline discovery replay', () => {
  it('keeps the flagship universe unchanged', () => {
    expect(AI_STOCK_TRADER_DEFAULTS.universe.symbols).toEqual(DEFAULT_TRADABLE_SYMBOLS)
    expect(AI_STOCK_TRADER_DEFAULTS.universe.dynamicDiscovery.enabled).toBe(false)
  })

  it('reports both books on the same sessions and refuses a promotion that starts later', () => {
    const later = new Date(Date.parse(`${session}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
    const report = replayOfflineDiscovery({
      asOfSession: session,
      maxPromotions: 1,
      sessions: [
        { date: session, prices: prices(['AAPL', 'LLY', 'UNH']) },
        { date: next, prices: prices(['AAPL', 'LLY', 'UNH']) }
      ],
      decisions: [
        { session, symbol: 'AAPL', action: 'BUY', targetAllocationPct: 0.1 },
        { session, symbol: 'LLY', action: 'BUY', targetAllocationPct: 0.1 },
        { session, symbol: 'FUTURE', action: 'BUY', targetAllocationPct: 0.1 }
      ],
      candidates: [
        { symbol: 'LLY', sector: 'Healthcare' },
        { symbol: 'UNH', sector: 'Healthcare' },
        { symbol: 'FUTURE', sector: 'Healthcare' }
      ],
      barsBySymbol: {
        LLY: barsEnding(session, 51),
        UNH: barsEnding(session, 51),
        FUTURE: barsStarting(later, 5)
      }
    })

    expect(report.books.base_universe.sessions).toEqual([session, next])
    expect(report.books.discovery_promotions.sessions).toEqual([session, next])
    expect(report.promoted.map(row => row.symbol)).toEqual(['LLY'])
    expect(report.deferred).toEqual([
      { symbol: 'UNH', reason: 'promotion_cap' },
      { symbol: 'FUTURE', reason: 'first_bar_after_decision_session' }
    ])
    expect(report.books.base_universe.fills.map(fill => fill.symbol)).toEqual(['AAPL'])
    expect(report.books.discovery_promotions.fills.map(fill => fill.symbol)).toEqual(['AAPL', 'LLY'])
    expect(report.books.discovery_promotions.fills.every(fill => fill.fillSession === next)).toBe(true)
    expect(report.baseUniverse).toEqual(DEFAULT_TRADABLE_SYMBOLS)
    expect(AI_STOCK_TRADER_DEFAULTS.universe.dynamicDiscovery.enabled).toBe(false)
  })
})
