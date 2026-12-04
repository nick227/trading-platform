import { describe, expect, it } from 'vitest'
import {
  buildHistoricalMarketFixture,
  diagnoseTakeProfitRebuyConfigDefect,
  runFleetCapacityBenchmarks,
  runFleetHistoricalValidation,
} from '../../src/testing/fleetBenchmarkRunner.js'

describe('MR4 isolated 60-session fleet validation & capacity benchmarks', () => {
  it('validates all 15 platform programs over 60 NYSE sessions via daily_session_v1 replay with zero accounting discrepancies', async () => {
    const report = await runFleetHistoricalValidation({ sessionsCount: 60 })

    expect(report.hypothetical).toBe(true)
    expect(report.simulationModelVersion).toBe('daily_session_v1')
    expect(report.openingCapital).toBe(100_000)
    expect(report.sessionWindow.count).toBe(60)
    expect(report.inputProvenance).toMatchObject({
      actualHistoricalData: false,
      actualResearchDecisions: false,
      marketObservations: { kind: 'controlled_synthetic_fixture', source: 'frozen_fixture' },
      aiPersonalityDecisions: { kind: 'controlled_deterministic_proxy_fixture', usesLiveOrRecordedLlm: false },
      alphaResearchTraces: { kind: 'controlled_synthetic_fixture', usesActualAlphaPublications: false },
    })
    expect(report.programCount).toBe(15)
    expect(report.defectInactivePrograms).toEqual([])
    expect(report.accountingFailures).toEqual([])

    for (const p of report.programs) {
      expect(p.scheduledEvaluations).toBe(60)
      expect(p.completedEvaluations).toBe(60)
      expect(p.fills).toBeGreaterThan(0)
      expect(p.inactivityClassification).toBe('active')
      expect(p.accountingIntegrity).toEqual({
        pass: true,
        duplicateFills: 0,
        cashDiscrepancy: 0,
        positionDiscrepancy: 0,
      })
    }

    // Eleanor obeys weekly cadence (~48 non-final weekday sessions recorded as cadence_not_due)
    const eleanor = report.programs.find((p) => p.handle === 'eleanor')
    expect(eleanor).toBeDefined()
    expect(eleanor.cadence).toBe('weekly')
    expect(eleanor.rejectionReasons.cadence_not_due).toBeGreaterThan(40)

    // Alpha Research exercises verified fills as well as fail-closed research safeguards
    const alpha = report.programs.find((p) => p.templateId === 'tmpl_alpha_research')
    expect(alpha).toBeDefined()
    expect(alpha.fills).toBeGreaterThan(0)
    expect(alpha.rejectionReasons.stale_prediction).toBeGreaterThan(0)
    expect(alpha.rejectionReasons.below_min_confidence).toBeGreaterThan(0)
    expect(alpha.rejectionReasons.entry_price_drift).toBeGreaterThan(0)
    expect(alpha.rejectionReasons.degraded_research_run).toBeGreaterThan(0)

    // Take profit & rebuy completes full buy -> take_profit -> rebuy round-trips with $2k risk-aligned cap
    expect(report.takeProfitDiagnostic.defectDetected).toBe(true)
    expect(report.takeProfitDiagnostic.before).toMatchObject({
      maxOrderNotional: 10_000,
      fills: 0,
      inactivityClassification: 'suspected_implementation_defect',
    })
    expect(report.takeProfitDiagnostic.after.maxOrderNotional).toBe(2_000)
    expect(report.takeProfitDiagnostic.after.fills).toBeGreaterThanOrEqual(3)
    expect(report.takeProfitDiagnostic.after.inactivityClassification).toBe('active')
  }, 30_000)

  it('proves 100-250 fills/session workload benchmark, 1,000+ fill stress test, 4-way concurrency, crash recovery, and isolation guards', async () => {
    const cap = await runFleetCapacityBenchmarks()

    expect(cap.isolatedOperationalSimulation).toBe(true)
    expect(cap.simulationModelVersion).toBe('daily_session_v1')
    expect(cap.inputProvenance).toMatchObject({
      actualHistoricalData: false,
      actualResearchDecisions: false,
      workloadKind: 'controlled_synthetic_operational_load',
      operationalPortfolioMutation: false,
      storage: 'isolated_memory_prisma',
    })

    // Workload benchmark: 100-250 fills/session (5 sessions x 180 fills/session = 900 fills)
    expect(cap.workloadBenchmark.fillsPerSession).toBeGreaterThanOrEqual(100)
    expect(cap.workloadBenchmark.fillsPerSession).toBeLessThanOrEqual(250)
    expect(cap.workloadBenchmark.totalFills).toBe(900)
    expect(cap.workloadBenchmark.accountingIntegrity).toEqual({
      pass: true,
      duplicateFills: 0,
      cashDiscrepancy: 0,
      positionDiscrepancy: 0,
      leakedActiveReservations: 0,
    })

    // Stress benchmark: > 1,000 fills (1,080 fills) + concurrency + crash recovery + isolation
    expect(cap.stressBenchmark.totalFills).toBeGreaterThanOrEqual(1_000)
    expect(cap.stressBenchmark.totalFills).toBe(1_080)
    expect(cap.stressBenchmark.accountingIntegrity).toEqual({
      pass: true,
      duplicateFills: 0,
      cashDiscrepancy: 0,
      positionDiscrepancy: 0,
      leakedActiveReservations: 0,
    })
    expect(cap.stressBenchmark.concurrency).toMatchObject({
      workers: 4,
      queuedOrders: 20,
      filledOrders: 20,
      cashEntries: 20,
      activeReservations: 0,
      pass: true,
    })
    expect(cap.stressBenchmark.recovery).toMatchObject({
      orders: 10,
      rolledBackCleanly: true,
      recoveredFills: 10,
      cashEntriesAfterRecovery: 10,
      pass: true,
    })
    expect(cap.stressBenchmark.isolationGuards).toEqual({
      replayIsolationRejected: true,
      liveBrokerRejected: true,
      pass: true,
    })
  }, 60_000)

  it('confirms take-profit defect diagnostic reproduces cleanly without weakening DEFAULT_RISK_SETTINGS', async () => {
    const fixture = buildHistoricalMarketFixture({ evalSessions: 60 })
    const diag = await diagnoseTakeProfitRebuyConfigDefect(fixture)
    expect(diag.before.rejectionReasons.risk_per_trade).toBeGreaterThan(0)
    expect(diag.after.fills).toBeGreaterThan(0)
  }, 15_000)
})
