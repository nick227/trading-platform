import { describe, it, expect } from 'vitest'
import { DEFAULT_RISK_SETTINGS, legacyRiskChecks, orderNotionalLimit, sharesWithinLimit, unavailableRiskInputs } from '../../../worker/src/risk/riskCore.js'
import { computeBuyQuantity } from '../../../worker/src/engine/decisionCore.js'
import { safeFleetMaxOrderNotional } from '../../src/services/platformFleetService.js'
import { plainActivity, plainEvaluation } from '../../src/services/fleet/plainStatus.js'

// Production cases, 2026-12-04 (SPY close $728.08): platform rule bots sized from their allocation
// and order cap alone, then refused at the gate on every check.
const SPY = 728.08
const gate = (qty, equity, stop = 1) => legacyRiskChecks({ positionValue: qty * SPY, stopLossPct: stop, activeReservations: 0, settings: DEFAULT_RISK_SETTINGS,
  portfolioState: { totalValue: equity, cashBalance: equity, totalExposure: 0, dailyLoss: 0, drawdown: 0 } })
const failed = (qty, equity, stop) => gate(qty, equity, stop).filter(c => !c.passed).map(c => c.type)

describe('rule-bot orders are sized within the account’s own limits', () => {
  it('reproduces the refusals: the configured size broke the 10% position and 2% per-trade limits', () => {
    const trend = { config: { allocatedAmount: 10000, maxOrderNotional: 2000 } } // SPY Trend Filter, $10k account, no stop
    expect(computeBuyQuantity({ bot: trend, price: SPY })).toBe(2)
    expect(failed(2, 10000)).toEqual(['position_size', 'risk_per_trade'])
  })

  it('sizes within the same limits the gate checks, and never above the configured size', () => {
    // [equity, stop, shares the limits allow]
    for (const [equity, stop, expected] of [[10000, 1, 0], [10000, 0.1, 1], [5000, 1, 0], [100000, 1, 2], [100000, 0.08, 13]]) {
      const qty = sharesWithinLimit(orderNotionalLimit({ equity, stopLossPct: stop }), SPY)
      expect(qty).toBe(expected)
      if (qty > 0) expect(failed(qty, equity, stop)).toEqual([]) // passes the gate
      expect(failed(qty + 1, equity, stop).length).toBeGreaterThan(0) // and is the largest that does
    }
  })

  it('a stop lets more through: Loss Guard (10% stop, $10k) buys one share; a no-stop $10k bot cannot afford one', () => {
    const lossGuard = { config: { allocatedAmount: 10000, maxOrderNotional: 2000 } }
    expect(computeBuyQuantity({ bot: lossGuard, price: SPY, limit: orderNotionalLimit({ equity: 10000, stopLossPct: 0.1 }) })).toBe(1)
    expect(computeBuyQuantity({ bot: lossGuard, price: SPY, limit: orderNotionalLimit({ equity: 10000, stopLossPct: 1 }) })).toBe(0)
    // $100k account, no stop: the 2% per-trade limit ($2,000) still allows two shares.
    expect(computeBuyQuantity({ bot: { config: { allocatedAmount: 100000, maxOrderNotional: 2000 } }, price: SPY, limit: orderNotionalLimit({ equity: 100000 }) })).toBe(2)
  })

  it('fixed-quantity bots are held to the same limits', () => {
    expect(computeBuyQuantity({ bot: { config: { quantity: 5 } }, price: SPY, limit: orderNotionalLimit({ equity: 100000 }) })).toBe(2)
    expect(computeBuyQuantity({ bot: { config: { quantity: 5 } }, price: SPY })).toBe(5)
  })

  it('fleet provisioning uses the same rule', () => {
    expect(safeFleetMaxOrderNotional({ config: { exit: { rules: [] } } }, 100000)).toBe(2000)
    expect(safeFleetMaxOrderNotional({ config: { exit: { rules: [{ type: 'stop_loss', config: { pct: 10 } }] } } }, 100000)).toBe(10000)
    expect(safeFleetMaxOrderNotional({ config: { maxOrderNotional: 1000, exit: { rules: [] } } }, 10000)).toBe(200)
  })
})

describe('risk decisions and operational failures are told apart', () => {
  it('names the inputs that could not be computed', () => {
    expect(unavailableRiskInputs({ stress: { score: 0, error: 'no close for AAPL' }, execution: { score: 60 } })).toEqual([{ input: 'stress', error: 'no close for AAPL' }])
    expect(unavailableRiskInputs({ stress: { score: 100 } })).toEqual([])
  })

  it('says so plainly in public', () => {
    expect(plainEvaluation({ outcome: 'blocked_by_risk', reasonCode: 'below_one_share_within_limits',
      humanSummary: 'One share of SPY ($728.08) is more than its limits allow: 2% risk per trade without a stop allows $200.00 on $10000.00 equity' }))
      .toBe('Held: one share of SPY costs more than its limits allow.')
    expect(plainEvaluation({ outcome: 'error', reasonCode: 'risk_inputs_unavailable', humanSummary: 'Risk check could not run for AAPL: stress unavailable (x)' }))
      .toBe('Its safety check could not run, so it did not trade; it checks again next session.')
    expect(plainEvaluation({ outcome: 'blocked_by_risk', reasonCode: 'execution_moderate', humanSummary: 'Execution confidence (60/100) below 75 approval threshold' }))
      .toBe('Held: trading volume was too low.')
    expect(plainEvaluation({ outcome: 'blocked_by_risk', reasonCode: 'stress_critical', humanSummary: 'Blocked by risk policy: stress_critical' }))
      .toBe('Held while it recovers from recent losses.')
    expect(plainActivity({ kind: 'held_by_risk', reason: 'all_scores_healthy', summary: 'Position size $1456.16 exceeds 10% cap ($1000.00)' }))
      .toBe('Held: the order was larger than its 10% position limit.')
  })
})
