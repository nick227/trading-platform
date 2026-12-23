import { describe, it, expect } from 'vitest'
import { loadHealthSummary } from '../../src/v2/healthSummary.js'
import { listConnections } from '../../src/services/shell/connections.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const U = 'u1'
const NOW = new Date('2026-12-22T21:10:00.000Z')
const ago = (ms) => new Date(NOW.getTime() - ms)
const SHADOW = { V2_EXECUTION_ENABLED: 'true', V2_EXECUTION_MODE: 'shadow' }

describe('sync and feed health summary', () => {
  it('returns empty/unconnected readouts when nothing is recorded', async () => {
    const db = memoryPrisma()
    const health = await loadHealthSummary(db, U, { now: NOW, env: {} })
    expect(health).toEqual({
      feed: { at: null, status: null, result: null, stale: true },
      broker: { connected: false, lastSyncedAt: null, syncStatus: null, lastError: null, stale: false },
      missingStopCount: 0,
      shadow: { on: false, lastSweepAt: null },
    })
    expect((await listConnections(db, U, { now: NOW, env: {} })).health).toEqual(health)
  })

  it('reads a healthy feed run, active sync, zero missing stops, and SHADOW on', async () => {
    const db = memoryPrisma()
    await db.scheduledJobRun.create({ data: {
      jobId: 'v2_feed_health', status: 'completed', startedAt: ago(60_000), finishedAt: ago(59_000),
      details: { result: 'pass' },
    } })
    await db.brokerConnection.create({ data: {
      userId: U, status: 'active', lastSyncedAt: ago(30_000), syncStatus: 'ok', lastError: null,
    } })
    await db.brokerPosition.create({ data: {
      userId: U, brokerConnectionId: 'bcn_1', symbol: 'NVDA', qty: 10, protection: 'protected',
    } })
    await db.workerStatus.create({ data: {
      id: 'w1', lastSeen: NOW, health: { v2ExecutionStats: { lastTickAt: ago(5_000).toISOString() } },
    } })
    const health = await loadHealthSummary(db, U, { now: NOW, env: SHADOW })
    expect(health.feed).toMatchObject({ status: 'completed', result: 'pass', stale: false })
    expect(health.broker).toMatchObject({ connected: true, syncStatus: 'ok', lastError: null, stale: false })
    expect(health.missingStopCount).toBe(0)
    expect(health.shadow).toEqual({ on: true, lastSweepAt: ago(5_000).toISOString() })
  })

  it('flags a failed/stale feed, a sync error, and missing-stop alerts', async () => {
    const db = memoryPrisma()
    await db.scheduledJobRun.create({ data: {
      jobId: 'v2_feed_health', status: 'failed', startedAt: ago(20 * 60 * 60_000), finishedAt: ago(20 * 60 * 60_000),
      details: { result: 'fail' }, reason: 'core_streaming',
    } })
    await db.brokerConnection.create({ data: {
      userId: U, status: 'active', lastSyncedAt: ago(40 * 60_000), syncStatus: 'error', lastError: 'HTTP 401',
    } })
    await db.brokerPosition.create({ data: {
      userId: U, brokerConnectionId: 'bcn_1', symbol: 'AMD', qty: 5, protection: 'none',
      unprotectedSince: ago(5 * 60_000),
    } })
    await db.brokerPosition.create({ data: {
      userId: 'other', brokerConnectionId: 'bcn_x', symbol: 'AMD', qty: 5, protection: 'none',
      unprotectedSince: ago(5 * 60_000),
    } })
    const health = await loadHealthSummary(db, U, { now: NOW, env: {} })
    expect(health.feed).toMatchObject({ status: 'failed', result: 'fail', stale: true })
    expect(health.broker).toMatchObject({ connected: true, syncStatus: 'error', lastError: 'HTTP 401', stale: true })
    expect(health.missingStopCount).toBe(1)
    expect(health.shadow.on).toBe(false)
  })
})
