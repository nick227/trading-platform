import { describe, expect, it, vi } from 'vitest'
import { latestCompletedSimulationSession, engineSimulationObservation } from '../../src/execution/simulation/ingestion.js'
import { dailyOpeningObservation } from '../../src/execution/simulation/observations.js'
import { listUserCopilotProposals } from '../../src/services/ai/copilotProposalService.js'

describe('operational evidence and read boundaries', () => {
  it.each([
    ['2026-11-27T17:59:59Z', '2026-11-25'],
    ['2026-11-27T18:00:00Z', '2026-11-27'],
    ['2026-11-29T20:00:00Z', '2026-11-27'],
    ['2026-12-01T20:59:59Z', '2026-11-30'],
    ['2026-12-01T21:00:00Z', '2026-12-01']
  ])('collects only completed exchange sessions at %s', (at, expected) => {
    expect(latestCompletedSimulationSession(new Date(at))).toBe(expected)
  })
  it('rejects an earlier session returned by an upper-bound market-data query', () => {
    expect(() => engineSimulationObservation({ ticker: 'SPY', session: '2026-11-25' }, { symbol: 'SPY', session: '2026-11-27' })).toThrow('mismatch')
  })
  it.each([
    { modelVersion: 'daily_session_v2', calendarVersion: 'xnys_2020_2028_v1' },
    { modelVersion: 'daily_session_v1', calendarVersion: 'unversioned' },
    {}
  ])('refuses incompatible or absent producer contract versions', versions => {
    expect(() => engineSimulationObservation({ symbol: 'SPY', session: '2026-11-27', ...versions },
      { symbol: 'SPY', session: '2026-11-27' })).toThrow('contract_mismatch')
  })
  it('retains explicit provenance without inventing completion or adjustments', () => {
    const response = { modelVersion: 'daily_session_v1', calendarVersion: 'xnys_2020_2028_v1', ticker: 'SPY', session: '2026-11-27', timeframe: '1d', open: '100', complete: true,
      source: 'fixture', sourceVersion: '1', adjustmentBasis: 'unadjusted', observedAt: '2026-11-27T18:00:00Z' }
    const observation = engineSimulationObservation(response, { symbol: 'SPY', session: response.session })
    expect(dailyOpeningObservation({ ...observation, clockMode: 'exchange', availableAt: '2026-11-27T18:01:00Z' }).price).toBeDefined()
    delete response.adjustmentBasis
    expect(() => dailyOpeningObservation({ ...engineSimulationObservation(response, { symbol: 'SPY', session: response.session }), clockMode: 'exchange', availableAt: '2026-11-27T18:01:00Z' })).toThrow()
  })
  it('listing proposals uses only reads, without reconciliation or expiry writes', async () => {
    const findMany = vi.fn(async () => [])
    const db = new Proxy({ copilotProposal: { findMany } }, { get(target, key) {
      if (!(key in target)) throw new Error(`Unexpected read dependency: ${String(key)}`)
      return target[key]
    } })
    expect(await listUserCopilotProposals('u', { prismaClient: db })).toMatchObject({ actionable: [], recentResolved: [] })
    expect(findMany).toHaveBeenCalledTimes(2)
  })
})
