import { describe, expect, it } from 'vitest'
import { buildReconciliationReport as report } from '../../src/v2/reconciliationReport.js'

const fill = (side, qty, priceCents, minute, extra = {}) => ({
  eventId: 'e1', symbol: 'NVDA', side, qty, priceCents,
  filledAt: `2026-12-22T15:${String(minute).padStart(2, '0')}:00Z`,
  source: 'broker', supersededById: null, ...extra,
})

describe('buildReconciliationReport', () => {
  it('matches split buys and partial exits in execution order', () => {
    const fills = [fill('sell', 30, 10200, 3), fill('buy', 40, 10000, 1), fill('buy', 20, 10050, 2)]
    expect(report({ fills, brokerRealizedPnlCents: 5500, brokerOpenSymbols: ['NVDA'] })).toMatchObject({
      deskRealizedPnlCents: 5500, pnlDriftCents: 0, isExactMatch: true, untrackedBrokerPositions: [],
    })
    expect(report({ fills: [...fills, fill('sell', 30, 10100, 4)], brokerRealizedPnlCents: 8000 }))
      .toMatchObject({ deskRealizedPnlCents: 8000, isExactMatch: true })
  })

  it('excludes superseded manual rows from P&L, slippage, positions and counts', () => {
    const active = [fill('buy', 2, 10000, 1), fill('sell', 1, 10100, 3)]
    const stale = { source: 'manual', supersededById: 'replacement' }
    const args = {
      plannedEvents: [{ id: 'e1', entryPriceCents: 10000 }, { id: 'u', origin: 'unplanned_broker' }],
      brokerOpenSymbols: ['NVDA', 'AMD'], brokerRealizedPnlCents: 100,
    }
    expect(report({ ...args, fills: [...active,
      fill('buy', 10, 9000, 0, stale), fill('sell', 10, 11000, 2, stale),
      fill('buy', 10, 100, 0, { ...stale, eventId: 'u', symbol: 'AMD' }),
      fill('sell', 1, 100, 0, { ...stale, eventId: 'u', symbol: 'TSLA' }),
    ] })).toEqual(report({ ...args, fills: active }))
  })

  it.each([3, -2])('detects signed %i-cent drift', (drift) => {
    expect(report({ fills: [fill('buy', 1, 10000, 1), fill('sell', 1, 10100, 2)], brokerRealizedPnlCents: 100 + drift }))
      .toMatchObject({ deskRealizedPnlCents: 100, pnlDriftCents: drift, isExactMatch: false })
  })

  it('attributes unplanned fills by event origin and weights entry slippage', () => {
    const result = report({
      plannedEvents: [{ id: 'e1', entryPriceCents: 10000 }, { id: 'u', origin: 'unplanned_broker', entryPriceCents: 5000 }],
      fills: [fill('buy', 1, 10010, 1), fill('buy', 3, 10030, 2), fill('sell', 1, 10500, 3),
        fill('buy', 2, 5000, 1, { eventId: 'u', symbol: 'AMD', source: 'manual' }),
        fill('sell', 1, 5100, 2, { eventId: 'u', symbol: 'AMD' })],
    })
    expect(result).toMatchObject({ unplannedCount: 2, unplannedSymbols: ['AMD'] })
    expect(result.entrySlippageByEvent).toEqual({ e1: {
      plannedPriceCents: 10000, actualPriceCents: 10025, slippageCents: 25, slippageBps: 25,
    } })
  })

  it('reports missing broker positions and skips sells without an open long', () => {
    expect(report({ brokerOpenSymbols: ['TSLA', 'NVDA', 'AMD', 'AMD'], fills: [
      fill('sell', 5, 12000, 0), fill('buy', 2, 10000, 1), fill('sell', 3, 10100, 2),
      fill('sell', 1, 10100, 3), fill('buy', 1, 5000, 4, { symbol: 'AMD' }),
    ] })).toMatchObject({ deskRealizedPnlCents: 200, shortNotTrackedCount: 2, untrackedBrokerPositions: ['NVDA', 'TSLA'] })
  })

  it('does not close another event’s position in the same symbol', () => {
    expect(report({ brokerOpenSymbols: ['NVDA'], fills: [
      fill('buy', 1, 10000, 1), fill('sell', 1, 11000, 2, { eventId: 'other' }),
    ] })).toMatchObject({ deskRealizedPnlCents: 0, shortNotTrackedCount: 1, untrackedBrokerPositions: [] })
  })

  it('preserves fractional-cent basis across scale-outs and subsequent buys', () => {
    const buys = [fill('buy', 2, 100, 1), fill('buy', 1, 101, 2)]
    const split = [fill('sell', 1, 101, 3), fill('sell', 1, 101, 4), fill('sell', 1, 101, 5)]
    expect(report({ fills: [...buys, ...split] }).deskRealizedPnlCents).toBe(2)
    expect(report({ fills: [...buys, fill('sell', 3, 101, 3)] }).deskRealizedPnlCents).toBe(2)
    expect(report({ fills: [...buys, split[0], fill('buy', 1, 102, 4), fill('sell', 3, 103, 5)] }).deskRealizedPnlCents).toBe(7)
  })

  it('rounds half-cent gains and losses away from zero', () => {
    const buys = [fill('buy', 1, 100, 1), fill('buy', 1, 101, 2)]
    expect(report({ fills: [...buys, fill('sell', 1, 101, 3)] }).deskRealizedPnlCents).toBe(1)
    expect(report({ fills: [...buys, fill('sell', 1, 100, 3)] }).deskRealizedPnlCents).toBe(-1)
  })

  it('uses unrounded averages for bps and omits unavailable planned prices', () => {
    const fills = [fill('buy', 2, 9999, 1), fill('buy', 1, 10000, 2)]
    expect(report({ fills, plannedEvents: [{ id: 'e1', entryPriceCents: 10000 }] }).entrySlippageByEvent.e1)
      .toEqual({ plannedPriceCents: 10000, actualPriceCents: 9999, slippageCents: -1, slippageBps: -0.67 })
    for (const plannedEvents of [[], [{ id: 'e1' }], [{ id: 'e1', entryPriceCents: 0 }]]) {
      expect(report({ fills, plannedEvents }).entrySlippageByEvent).toEqual({})
    }
  })

  it('does not mutate inputs and retains input order at equal timestamps', () => {
    const fills = Object.freeze([Object.freeze(fill('buy', 1, 100, 1)), Object.freeze(fill('sell', 1, 101, 1))])
    const plannedEvents = Object.freeze([Object.freeze({ id: 'e1', entryPriceCents: 100 })])
    const args = Object.freeze({ fills, plannedEvents, brokerOpenSymbols: Object.freeze(['NVDA']) })
    expect(report(args)).toEqual(report(args))
    expect(report(args).deskRealizedPnlCents).toBe(1)
  })

  it.each([{ qty: 0 }, { qty: 1.5 }, { priceCents: 1.5 }, { filledAt: null }, { side: 'short' }])('rejects invalid normalized fills: %j', (invalid) => {
    expect(() => report({ fills: [fill('buy', 1, 100, 1, invalid)] })).toThrow()
  })

  it('returns an exact empty report', () => {
    expect(report({ plannedEvents: [], fills: [], brokerRealizedPnlCents: 0, brokerOpenSymbols: [] })).toEqual({
      deskRealizedPnlCents: 0, pnlDriftCents: 0, isExactMatch: true, unplannedCount: 0, unplannedSymbols: [],
      entrySlippageByEvent: {}, untrackedBrokerPositions: [], shortNotTrackedCount: 0,
    })
    expect(report()).toEqual(report({}))
  })

  it('reconciles exact fractional micro-shares without rounding thresholds', () => {
    // 0.1 + 0.2 - 0.3 = 0 closes cleanly (no phantom open symbol).
    const closed = report({
      qtyScale: 1_000_000,
      brokerOpenSymbols: [],
      brokerRealizedPnlCents: 300,
      fills: [
        fill('buy', 100_000, 10_000, 1),
        fill('buy', 200_000, 10_000, 2),
        fill('sell', 300_000, 11_000, 3),
      ],
    })
    expect(closed).toMatchObject({ deskRealizedPnlCents: 300, pnlDriftCents: 0, isExactMatch: true, untrackedBrokerPositions: [] })

    // 0.0001 share (100 micro-shares) remains open and matches brokerOpenSymbols.
    const tiny = report({
      qtyScale: 1_000_000,
      brokerOpenSymbols: ['NVDA'],
      brokerRealizedPnlCents: 0,
      fills: [fill('buy', 100, 50_000, 1)],
    })
    expect(tiny).toMatchObject({ deskRealizedPnlCents: 0, isExactMatch: true, untrackedBrokerPositions: [] })
  })
})
