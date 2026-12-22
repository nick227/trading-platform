import { describe, it, expect } from 'vitest'
import { evaluateFeedHealth, runFeedHealthCheck, checkTimesFor, isCheckTime, feedHealthView, pickWorker } from '../../src/v2/feedHealth.js'
import { slotSnapshot, allocate } from '../../../worker/src/v2/streamAllocator.js'
import { statusComponents, sessionState } from '../../src/routes/publicStatusRoutes.js'
import { trackJob } from '../../src/jobs/jobRuns.js'
import { UNIVERSE } from '../../src/v2/feedState.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const NOW = new Date('2026-12-22T14:40:00Z') // 9:40 AM ET, Tue
const ago = (ms) => new Date(NOW.getTime() - ms)
const EXTRA = Array.from({ length: 25 }, (_, i) => `X${String.fromCharCode(65 + i)}`) // 25 dynamic wants → 20 streamed + 5 polled

function world({ core = UNIVERSE, wanted = EXTRA, mutate = (x) => x } = {}) {
  const demand = { core, recent: wanted }
  const alloc = allocate(demand)
  const slots = slotSnapshot(demand, alloc, ago(10_000))
  const feedRows = [
    ...alloc.stream.map((symbol) => ({ symbol, feed: 'iex', lastObservedAt: ago(2_000), streamConnected: true, updatedAt: ago(2_000) })),
    ...alloc.poll.map((symbol) => ({ symbol, feed: 'poll', lastObservedAt: ago(20_000), streamConnected: true, updatedAt: ago(10_000) })),
  ]
  const worker = { id: 'w1', lastSeen: ago(3_000), lastWsOkAt: ago(3_000), lastRestOkAt: ago(3_000),
    health: { v2LiveFeed: 'started', v2Feed: { connected: true, authenticated: true }, v2Poller: { lastPollAt: ago(8_000) }, v2Slots: slots } }
  return mutate({ worker, feedRows, alloc })
}

describe('v2 feed health check', () => {
  it('passes with 10 core pinned, 20 dynamic and 5 overflow polled', () => {
    const w = world()
    expect(w.alloc.stream).toHaveLength(30)
    const r = evaluateFeedHealth({ now: NOW, ...w })
    expect(r.status).toBe('pass')
    expect(r.counts).toEqual({ corePinned: 10, coreLive: 10, dynamicUsed: 20, overflowCount: 5, streamed: 30, limit: 30 })
  })
  it('fails when a core symbol is stale or missing its slot', () => {
    const r = evaluateFeedHealth({ now: NOW, ...world({ mutate: (w) => { w.feedRows.find((f) => f.symbol === 'NVDA').lastObservedAt = ago(5 * 60_000); return w } }) })
    expect(r.status).toBe('fail')
    expect(r.anomalies.join()).toMatch(/core_streaming: not streaming: NVDA STALE/)
    const r2 = evaluateFeedHealth({ now: NOW, ...world({ mutate: (w) => { w.worker.health.v2Slots.stream = w.worker.health.v2Slots.stream.filter((s) => s.symbol !== 'SPY'); return w } }) })
    expect(r2.anomalies.join()).toMatch(/SPY no slot/)
  })
  it('a core symbol a few seconds quiet (DELAYED ≤ 60 s) still counts as streaming', () => {
    const r = evaluateFeedHealth({ now: NOW, ...world({ mutate: (w) => { w.feedRows.find((f) => f.symbol === 'IWM').lastObservedAt = ago(20_000); return w } }) })
    expect(r.status).toBe('pass')
    expect(r.counts.coreLive).toBe(9)
  })
  it('fails on too many dynamic slots, an idle poller, an unrefreshed overflow row, a dead stream or old heartbeat', () => {
    const over = world({ mutate: (w) => { w.worker.health.v2Slots.dynamicUsed = 21; return w } })
    expect(evaluateFeedHealth({ now: NOW, ...over }).anomalies.join()).toMatch(/slot_budget/)
    const idle = world({ mutate: (w) => { w.worker.health.v2Poller.lastPollAt = ago(5 * 60_000); return w } })
    expect(evaluateFeedHealth({ now: NOW, ...idle }).anomalies.join()).toMatch(/overflow_polled: poller last polled/)
    const stale = world({ mutate: (w) => { w.feedRows.find((f) => f.feed === 'poll').updatedAt = ago(5 * 60_000); return w } })
    expect(evaluateFeedHealth({ now: NOW, ...stale }).anomalies.join()).toMatch(/not refreshed: XU/)
    const ws = world({ mutate: (w) => { w.worker.health.v2Feed = { connected: false, authenticated: false, lastError: 'alpaca 406: connection limit exceeded' }; return w } })
    expect(evaluateFeedHealth({ now: NOW, ...ws }).anomalies.join()).toMatch(/iex_stream: .*connection limit/)
    const hb = world({ mutate: (w) => { w.worker.lastSeen = ago(10 * 60_000); return w } })
    expect(evaluateFeedHealth({ now: NOW, ...hb }).anomalies.join()).toMatch(/worker_heartbeat/)
    expect(evaluateFeedHealth({ now: NOW, worker: null, feedRows: [] }).status).toBe('fail')
  })
  it('picks the worker that reports the v2 feed', () => {
    expect(pickWorker([{ id: 'legacy', lastSeen: NOW, health: {} }, { id: 'v2', lastSeen: ago(1000), health: { v2Feed: {} } }]).id).toBe('v2')
  })
})

describe('v2 feed health job', () => {
  it('runs 10 min after the open and 10 min before the close, half days included', () => {
    expect(checkTimesFor('2026-12-22').map((d) => d.toISOString())).toEqual(['2026-12-22T14:40:00.000Z', '2026-12-22T20:50:00.000Z'])
    expect(checkTimesFor('2026-12-24').map((d) => d.toISOString())).toEqual(['2026-12-24T14:40:00.000Z', '2026-12-24T17:50:00.000Z']) // 12:50 PM ET
    expect(checkTimesFor('2026-12-25')).toEqual([])
    expect(isCheckTime(new Date('2026-12-22T14:40:30Z'))).toBe(true)
    expect(isCheckTime(new Date('2026-12-22T17:50:00Z'))).toBe(false) // 12:50 on a full day
    expect(isCheckTime(new Date('2026-12-24T17:50:00Z'))).toBe(true)
  })
  it('records pass/fail in ScheduledJobRun and skips outside regular hours', async () => {
    const db = memoryPrisma()
    db.workerStatus = { rows: [], findMany: async () => db.workerStatus.rows }
    db.scheduledJobRun = { rows: [], create: async ({ data }) => { const r = { id: `r${db.scheduledJobRun.rows.length}`, ...data }; db.scheduledJobRun.rows.push(r); return r },
      update: async ({ where, data }) => Object.assign(db.scheduledJobRun.rows.find((r) => r.id === where.id), data),
      findMany: async () => [...db.scheduledJobRun.rows].reverse() }
    const w = world()
    db.workerStatus.rows.push(w.worker)
    for (const f of w.feedRows) db.marketFeedState.rows.push(f)
    const quiet = { warn: () => {}, info: () => {} }
    await trackJob(db, { jobId: 'v2_feed_health', log: quiet }, () => runFeedHealthCheck(db, { now: NOW, log: quiet }))
    expect(db.scheduledJobRun.rows[0]).toMatchObject({ status: 'completed', details: { result: 'pass', counts: { corePinned: 10, dynamicUsed: 20, overflowCount: 5 } } })
    expect(db.scheduledJobRun.rows[0].details.checks.core_streaming).toMatchObject({ ok: true })
    db.marketFeedState.rows.find((f) => f.symbol === 'QQQ').feed = 'poll'
    await trackJob(db, { jobId: 'v2_feed_health', log: quiet }, () => runFeedHealthCheck(db, { now: NOW, log: quiet }))
    expect(db.scheduledJobRun.rows[1]).toMatchObject({ status: 'failed' })
    expect(db.scheduledJobRun.rows[1].reason).toMatch(/QQQ feed poll/)
    expect(await runFeedHealthCheck(db, { now: new Date('2026-12-22T22:00:00Z') })).toMatchObject({ status: 'skipped' })
    const view = await feedHealthView(db, { now: NOW })
    expect(view.iexSlots).toMatchObject({ used: 30, corePinned: 10, dynamicUsed: 20, overflowCount: 5 })
    expect(view.runs[0]).toMatchObject({ status: 'failed' })
    const comps = statusComponents(view)
    expect(comps.find((c) => c.name === 'Feed Health Check').state).toBe('Failed')
    expect(comps.find((c) => c.name === 'Live Quote Stream (Beta IEX)').state).toBe('Degraded')
  })
  it('names the session state for the public page', () => {
    expect(sessionState(new Date('2026-12-22T14:40:00Z'))).toMatchObject({ date: '2026-12-22', state: 'Open' })
    expect(sessionState(new Date('2026-12-24T19:00:00Z')).state).toBe('Closed for the day')
  })
})
