import { describe, expect, it } from 'vitest'
import {
  assertSimulationTransition, buildSimulationInstructions, DAILY_SIMULATION_MODEL_VERSION,
  readSimulationInstructions, simulationLifecycleState, SIMULATION_TERMINAL_STATUSES
} from '../../src/execution/simulation/contract.js'

const instruction = (overrides = {}) => ({
  clockMode: 'exchange', orderType: 'market', timeInForce: 'day',
  decisionAt: '2026-12-01T22:00:00.000Z', acceptedAt: '2026-12-01T22:01:00.000Z',
  eligibleAt: '2026-12-02T14:30:00.000Z', eligibleSession: '2026-12-02',
  expiresAt: '2026-12-02T21:00:00.000Z', ...overrides
})
const row = (overrides = {}) => ({ ...buildSimulationInstructions(instruction()), status: 'queued', ...overrides })

describe('versioned daily simulation instructions', () => {
  it('round-trips explicit instructions without a host clock or legacy metadata', () => {
    const data = buildSimulationInstructions(instruction())
    expect(data.simulationModelVersion).toBe(DAILY_SIMULATION_MODEL_VERSION)
    expect(readSimulationInstructions({ ...data, simSession: '1999-01-01', sourceId: 'paper-now' })).toEqual(data)
    expect(data.simulationAcceptedAt.toISOString()).toBe('2026-12-01T22:01:00.000Z')
    expect(data.simulationEligibleAt.toISOString()).toBe('2026-12-02T14:30:00.000Z')
    expect(data).not.toHaveProperty('filledAt')
    expect(data).not.toHaveProperty('filledPrice')
    expect(data).not.toHaveProperty('status')
  })

  it('keeps historical fills and historical queued instructions unversioned', () => {
    for (const status of ['filled', 'queued', 'cancelled', 'submitted']) {
      const legacy = Object.freeze({ status, simSession: '2026-11-30', sourceId: 'paper-now', filledPrice: 123, filledAt: '2026-12-01T01:00:00Z' })
      expect(readSimulationInstructions(legacy)).toBeNull()
      expect(simulationLifecycleState(legacy)).toBeNull()
      expect(() => assertSimulationTransition(legacy, 'processing')).toThrow('Legacy execution')
      expect(legacy.filledPrice).toBe(123)
    }
  })

  it('fails closed for unknown or partially persisted versions rather than using legacy behavior', () => {
    expect(() => readSimulationInstructions(row({ simulationContractVersion: 2 }))).toThrow('Unsupported simulation contract version')
    expect(() => readSimulationInstructions(row({ simulationModelVersion: 'intraday_v1' }))).toThrow('Unsupported simulation model version')
    expect(() => readSimulationInstructions(row({ simulationModelVersion: undefined }))).toThrow('explicit model version')
    expect(() => readSimulationInstructions(row({ simulationContractVersion: null }))).toThrow('Unversioned execution')
    expect(() => readSimulationInstructions(row({ simulationAcceptedAt: null }))).toThrow()
  })

  it('preserves six-decimal limit and stop prices without binary-float rounding', () => {
    const limit = buildSimulationInstructions(instruction({ orderType: 'limit', limitPrice: '99999999999999.123456' }))
    expect(limit.simulationLimitPrice).toBe('99999999999999.123456')
    expect(readSimulationInstructions(limit).simulationLimitPrice).toBe(limit.simulationLimitPrice)
    const stop = buildSimulationInstructions(instruction({ orderType: 'stop', stopPrice: '0.000001' }))
    expect(stop.simulationStopPrice).toBe('0.000001')
    expect(stop.simulationLimitPrice).toBeNull()
  })

  it.each(['0', '-1', 'NaN', 'Infinity', '0.0000001', '100000000000000', '1e2', true])('rejects invalid or unrepresentable price %s', value => {
    expect(() => buildSimulationInstructions(instruction({ orderType: 'limit', limitPrice: value }))).toThrow()
  })

  it.each([
    { orderType: 'limit' }, { orderType: 'stop' }, { limitPrice: '100' }, { stopPrice: '100' },
    { orderType: 'limit', limitPrice: '100', stopPrice: '101' },
    { orderType: 'stop_limit' }, { timeInForce: 'ioc' }, { clockMode: 'wall' },
    { decisionAt: '2026-12-02T22:00:00Z' }, { eligibleAt: '2026-12-01T22:01:00Z' },
    { eligibleAt: '2026-12-01T14:30:00Z' }, { expiresAt: null },
    { expiresAt: '2026-12-02T14:30:00Z' }, { timeInForce: 'gtc' },
    { acceptedAt: '2026-12-01T22:01:00' }, { eligibleSession: '2026-02-30' },
    { acceptedAt: '2026-02-30T22:01:00Z' }, { referenceQuote: 100 },
    { modelVersion: 'immediate_quote' }
  ])('rejects ambiguous or retrospective instruction %j', patch => {
    expect(() => buildSimulationInstructions(instruction(patch))).toThrow()
  })

  it('supports explicit replay time and GTC without inventing expiration', () => {
    const data = buildSimulationInstructions(instruction({
      clockMode: 'replay', timeInForce: 'gtc', expiresAt: null,
      decisionAt: '2020-01-02T21:00:00Z', acceptedAt: '2020-01-02T21:00:01Z',
      eligibleAt: '2020-01-03T14:30:00Z', eligibleSession: '2020-01-03'
    }))
    expect(data.simulationExpiresAt).toBeNull()
    expect(readSimulationInstructions(data)).toEqual(data)
  })

  it('requires an explicit pending-to-processing step before a fill', () => {
    expect(simulationLifecycleState(row())).toBe('pending')
    expect(() => assertSimulationTransition(row(), 'filled')).toThrow()
    expect(() => assertSimulationTransition(row(), 'processing')).not.toThrow()
    expect(() => assertSimulationTransition(row({ status: 'processing' }), 'filled')).not.toThrow()
    expect(() => assertSimulationTransition(row({ status: 'processing' }), 'queued')).not.toThrow()
    expect(simulationLifecycleState(row({ status: 'refused' }))).toBe('rejected')
  })

  it.each(SIMULATION_TERMINAL_STATUSES)('does not reopen terminal %s executions', status => {
    for (const target of ['queued', 'processing', 'filled']) {
      expect(() => assertSimulationTransition(row({ status }), target)).toThrow()
    }
  })

  it('does not resubmit uncertain attempts or admit broker-only states', () => {
    expect(() => assertSimulationTransition(row({ status: 'needs_reconciliation' }), 'queued')).toThrow()
    expect(() => assertSimulationTransition(row({ status: 'needs_reconciliation' }), 'filled')).not.toThrow()
    for (const status of ['submitted', 'partially_filled', 'toString']) {
      expect(() => simulationLifecycleState(row({ status }))).toThrow()
    }
  })
})
