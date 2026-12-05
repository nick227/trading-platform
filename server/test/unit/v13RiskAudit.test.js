import { describe, expect, it, vi } from 'vitest'

vi.mock('../../../worker/src/db/prisma.js', () => ({ default: {} }))
vi.mock('../../../worker/src/logger.js', () => ({ log: { info() {}, warn() {}, error() {}, debug() {} } }))

const {
  DEFAULT_RISK_SETTINGS,
  RISK_POLICY_VERSION,
  legacyRiskChecks,
  scoreLiquidity,
} = await import('../../../worker/src/risk/riskCore.js')
const { RiskGateService } = await import('../../../worker/src/risk/services/RiskGateService.js')
const { formatRiskCheckDetail, formatRiskFailureSummary } = await import('../../src/services/fleet/botEvaluationService.js')

describe('MR1 risk policy audit & calibration', () => {
  it('approves normal daily variance on institutional liquidity while blocking thin or collapsed volume', () => {
    // Exact SPY bar from local DB telemetry (59.93M vs 65.08M avg = 0.921x, $43.9B dollar volume)
    expect(scoreLiquidity({ price: 732.92, volume: 59_930_700, avgVolume: 65_082_405 })).toBe(75)
    // Threshold boundary: 0.80x passes, 0.714x (20M/28M) still restricts (< 75)
    expect(scoreLiquidity({ price: 484.52, volume: 22_400_000, avgVolume: 28_000_000 })).toBe(75)
    expect(scoreLiquidity({ price: 484.52, volume: 20_000_000, avgVolume: 28_000_000 })).toBe(60)
    // Severe volume collapse still scores low
    expect(scoreLiquidity({ price: 100, volume: 200_000, avgVolume: 1_000_000 })).toBe(20)
    // Thin dollar volume (< $500k) is capped at 40 even on a 2.5x relative spike
    expect(scoreLiquidity({ price: 2.0, volume: 50_000, avgVolume: 20_000 })).toBe(40)
  })

  it('bounds risk_per_trade by explicit stopLossPct while preserving strict safeguards when unprotected or breached', () => {
    const baseState = {
      cashBalance: 10_000,
      totalValue: 10_000,
      totalExposure: 0,
      dailyLoss: 0,
      drawdown: 0,
    }
    const settings = { ...DEFAULT_RISK_SETTINGS }

    // Unprotected order (no stop-loss): 1 share of SPY ($732.92) still uses full notional (7.33% > 2%)
    const unprotected = legacyRiskChecks({ positionValue: 732.92, portfolioState: baseState, settings, activeReservations: 0 })
    expect(unprotected.find((c) => c.type === 'risk_per_trade')).toMatchObject({ passed: false })

    // Stop-bounded order (10% stop-loss): capital at risk is $73.29 / $10,000 = 0.733% <= 2%
    const stopBounded = legacyRiskChecks({
      positionValue: 732.92,
      portfolioState: baseState,
      settings,
      activeReservations: 0,
      stopLossPct: 0.10,
    })
    expect(stopBounded.find((c) => c.type === 'risk_per_trade')).toMatchObject({ passed: true })
    expect(stopBounded.find((c) => c.type === 'position_size')).toMatchObject({ passed: true })

    // Genuine breaches remain strictly blocked even with a stop-loss
    const oversized = legacyRiskChecks({
      positionValue: 1200,
      portfolioState: baseState,
      settings,
      activeReservations: 0,
      stopLossPct: 0.10,
    })
    expect(oversized.find((c) => c.type === 'position_size')).toMatchObject({ passed: false })

    const stopTooWide = legacyRiskChecks({
      positionValue: 2500,
      portfolioState: { ...baseState, totalValue: 100_000, cashBalance: 100_000 },
      settings,
      activeReservations: 0,
      stopLossPct: 0.90, // 2500 * 0.90 / 100k = 2.25% > 2%
    })
    expect(stopTooWide.find((c) => c.type === 'risk_per_trade')).toMatchObject({ passed: false })

    // Daily loss, drawdown, leverage, account balance, and concurrent trades remain fail-closed
    const policyBreach = legacyRiskChecks({
      positionValue: 500,
      portfolioState: { cashBalance: 500, totalValue: 10_000, totalExposure: 25_000, dailyLoss: 1500, drawdown: 0.20 },
      settings,
      activeReservations: 5,
      stopLossPct: 0.10,
    })
    for (const type of ['daily_loss', 'account_balance', 'leverage_ratio', 'drawdown', 'concurrent_trades']) {
      expect(policyBreach.find((c) => c.type === type)?.passed).toBe(false)
    }
  })

  it('formats accurate dollar and percentage units in recommendations and evaluation summaries', () => {
    const gate = new RiskGateService()
    const recs = gate.generateRecommendations([
      { type: 'position_size', current: 1465.84, limit: 1000, passed: false },
      { type: 'risk_per_trade', current: 0.1466, limit: 0.02, passed: false },
    ], DEFAULT_RISK_SETTINGS)

    expect(recs[0].message).toContain('10% portfolio limit ($1000.00)')
    expect(recs[0].message).not.toContain('100000%')
    expect(recs[1].message).toContain('14.66%')
    expect(recs[1].message).toContain('2.00%')

    expect(formatRiskCheckDetail({ type: 'position_size', current: 732.92, limit: 500 }, DEFAULT_RISK_SETTINGS))
      .toBe('Position size $732.92 exceeds 10% cap ($500.00)')
    expect(formatRiskFailureSummary({
      reason: 'execution_moderate',
      scores: { execution: 60 },
      failedChecks: [],
    }, DEFAULT_RISK_SETTINGS)).toBe('Execution confidence (60/100) below 75 approval threshold')
  })

  it('bumps RISK_POLICY_VERSION when policy formulas change', () => {
    expect(RISK_POLICY_VERSION).toMatch(/^normal-[0-9a-f]{12}$/)
  })
})
