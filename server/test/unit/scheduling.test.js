import { beforeEach, describe, expect, it, vi } from 'vitest'
import fastify from 'fastify'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { AE_OUTPUTS } from '../../src/clients/engineOutputs.js'
import { JOB_GRAPH } from '../../src/jobs/jobGraph.js'
import { readinessFor, runWhenReady, trackJob } from '../../src/jobs/jobRuns.js'
import { compareRegimeTiming } from '../../src/jobs/regimeTimingShadow.js'
import { runScheduledResearch } from '../../src/jobs/scheduledResearch.js'
import { flushEngineReads, meterClient, pendingEngineReads, resetEngineReadMeter } from '../../src/clients/engineReadMeter.js'
import { scheduleReport } from '../../src/services/scheduling/scheduleReport.js'

const { default: routes, cache } = await import('../../src/routes/alphaEnginePublic.js')

// 2026-12-07 (Monday) 19:30 ET → the expected completed session is 2026-12-07.
const NOW = () => new Date('2026-12-08T00:30:00Z')
const READY = { ready: true }
const session = (s, outputs = {}) => ({ session: s, status: 'complete', readiness: { outputs } })
const allReady = Object.fromEntries(JOB_GRAPH.research_workflows.requires.alphaEngine.map(o => [o, { state: 'ready' }]))

describe('job graph', () => {
  it('declares only known, non-shadow Alpha Engine outputs', () => {
    for (const [id, job] of Object.entries(JOB_GRAPH)) {
      for (const o of [...job.requires.alphaEngine, ...(job.requires.optional?.alphaEngine ?? [])]) {
        expect(AE_OUTPUTS[o], `${id} → ${o}`).toBeDefined()
        expect(['production', 'current'], `${id} → ${o}`).toContain(AE_OUTPUTS[o].status)
      }
    }
  })

  it('keeps simulation jobs on their clock and original-source research independent of Alpha Engine', () => {
    for (const job of Object.values(JOB_GRAPH).filter(j => j.decides === 'simulation')) expect(job.gate).toBe('clock')
    expect(JOB_GRAPH.original_source_research.requires.alphaEngine).toEqual([])
    expect(JOB_GRAPH.original_source_research.gate).toBe('clock')
    expect(JOB_GRAPH.research_workflows.retry).toMatchObject({ attempts: 5, intervalMinutes: 30 })
  })
})

describe('readinessFor', () => {
  it('is ready when every declared output is available for the expected session', async () => {
    const outputs = { ...allReady, market_regime: { state: 'on_request' }, base_rate_table: { state: 'artifact' } }
    const r = await readinessFor({ getLatestSession: async () => session('2026-12-07', outputs) }, 'research_workflows', '2026-12-07')
    expect(r).toMatchObject({ ready: true, session: '2026-12-07', missing: [] })
  })

  it('names what is missing: behind, failed, initializing', async () => {
    const behind = await readinessFor({ getLatestSession: async () => session('2026-12-04', allReady) }, 'research_workflows', '2026-12-07')
    expect(behind).toMatchObject({ ready: false, engine: 'behind' })
    const failed = await readinessFor({ getLatestSession: async () => session('2026-12-07', { ...allReady, price_range: { state: 'failed', reason: 'ranges: exhausted' } }) }, 'research_workflows', '2026-12-07')
    expect(failed.missing).toEqual([{ output: 'price_range', state: 'failed', reason: 'ranges: exhausted' }])
    const init = await readinessFor({ getLatestSession: async () => { throw Object.assign(new Error('x'), { statusCode: 503, body: { status: 'initializing' } }) } }, 'research_workflows', '2026-12-07')
    expect(init).toMatchObject({ ready: false, engine: 'initializing' })
  })

  it('falls back to session completeness for an Alpha Engine without per-output readiness', async () => {
    const r = await readinessFor({ getLatestSession: async () => ({ session: '2026-12-07', status: 'complete' }) }, 'research_workflows', '2026-12-07')
    expect(r).toMatchObject({ ready: true, engine: 'no_readiness' })
  })
})

describe('trackJob and runWhenReady', () => {
  let db
  beforeEach(() => { db = createMemoryPrisma() })

  it('records an execution without changing its result, and records failures', async () => {
    expect(await trackJob(db, { jobId: 'ai_fleet_close', now: NOW }, async () => ({ ok: true, session: '2026-12-07', bots: [{ status: 'ok' }] })))
      .toEqual({ ok: true, session: '2026-12-07', bots: [{ status: 'ok' }] })
    await expect(trackJob(db, { jobId: 'regime_snapshot', now: NOW }, async () => { throw new Error('boom') })).rejects.toThrow('boom')
    const rows = await db.scheduledJobRun.findMany({})
    expect(rows.map(r => [r.jobId, r.status, r.session])).toEqual([['ai_fleet_close', 'completed', '2026-12-07'], ['regime_snapshot', 'failed', null]])
    expect(rows[0].details.bots).toEqual({ count: 1, byStatus: { ok: 1 } })
    expect(rows[1].reason).toBe('boom')
  })

  it('waits with bounded retries, then gives up naming the missing outputs', async () => {
    const sleep = vi.fn(async () => {})
    const run = vi.fn()
    const out = await runWhenReady({ prismaClient: db, engine: { getLatestSession: async () => session('2026-12-04', allReady) },
      jobId: 'research_workflows', expectedSession: '2026-12-07', run, sleep, now: NOW, log: { log() {}, warn() {} } })
    expect(out.status).toBe('gave_up')
    expect(run).not.toHaveBeenCalled()
    expect(sleep).toHaveBeenCalledTimes(4)
    expect(sleep).toHaveBeenCalledWith(30 * 60_000)
    const rows = await db.scheduledJobRun.findMany({})
    expect(rows.map(r => r.status)).toEqual(['waiting', 'waiting', 'waiting', 'waiting', 'gave_up'])
    expect(rows[4].reason).toMatch(/daily_bars: pending/)
  })

  it('runs once when readiness arrives on a later attempt', async () => {
    let n = 0
    const engine = { getLatestSession: async () => (++n < 3 ? session('2026-12-04', allReady) : session('2026-12-07', allReady)) }
    const run = vi.fn(async r => ({ status: 'ran', session: r.session }))
    const out = await runWhenReady({ prismaClient: db, engine, jobId: 'research_workflows', expectedSession: '2026-12-07', run,
      sleep: async () => {}, now: NOW, log: { log() {}, warn() {} } })
    expect(out).toMatchObject({ status: 'ran', attempt: 3 })
    expect(run).toHaveBeenCalledTimes(1)
    expect((await db.scheduledJobRun.findMany({})).map(r => r.status)).toEqual(['waiting', 'waiting', 'completed'])
  })
})

describe('runScheduledResearch', () => {
  const env = { ENABLE_RESEARCH_WORKFLOWS: 'true' }
  const quiet = { log() {}, warn() {} }

  it('runs original-source research even when Alpha Engine is down, and gives up on the analysts', async () => {
    const db = createMemoryPrisma()
    const runOriginalSource = vi.fn(async () => ({ status: 'ran', runs: [] }))
    const runAnalysts = vi.fn()
    const out = await runScheduledResearch({ prismaClient: db, env, now: NOW, log: quiet, sleep: async () => {}, provider: {},
      engine: { getLatestSession: async () => { throw Object.assign(new Error('down'), { statusCode: 502 }) } }, runOriginalSource, runAnalysts })
    expect(runOriginalSource).toHaveBeenCalledWith(expect.objectContaining({ session: '2026-12-07' }))
    expect(runAnalysts).not.toHaveBeenCalled()
    expect(out).toMatchObject({ expectedSession: '2026-12-07', originalSource: { status: 'ran' }, analysts: { status: 'gave_up' }, regimeShadow: { status: 'skipped' } })
  })

  it('when ready: analysts run for Alpha Engine\'s session without original-source, then the regime comparison is recorded', async () => {
    const db = createMemoryPrisma()
    const runAnalysts = vi.fn(async ({ session }) => ({ status: 'ran', session, runs: [] }))
    const compareRegime = vi.fn(async ({ session }) => ({ status: 'completed', session, sameRegime: false, clockSnapshot: { asOf: '2026-12-04' }, afterEngine: { asOf: '2026-12-07' } }))
    const out = await runScheduledResearch({ prismaClient: db, env, now: NOW, log: quiet, provider: {},
      engine: { getLatestSession: async () => session('2026-12-07', allReady) },
      runOriginalSource: async () => ({ status: 'ran', runs: [] }), runAnalysts, compareRegime })
    expect(runAnalysts).toHaveBeenCalledWith(expect.objectContaining({ session: '2026-12-07', includeOriginalSource: false }))
    expect(out).toMatchObject({ analysts: { status: 'ran', attempt: 1 }, regimeShadow: { status: 'completed', sameRegime: false } })
    const jobs = (await db.scheduledJobRun.findMany({})).map(r => [r.jobId, r.status])
    expect(jobs).toEqual([['original_source_research', 'completed'], ['research_workflows', 'completed'], ['regime_timing_shadow', 'completed']])
  })

  it('is off unless research workflows are enabled', async () => {
    expect(await runScheduledResearch({ env: {} })).toEqual({ status: 'disabled' })
  })
})

describe('compareRegimeTiming', () => {
  it('records the regime the gate used beside the after-engine regime, without writing a snapshot', async () => {
    const upsert = vi.fn()
    const prismaClient = { marketRegime: { upsert, findFirst: async () => ({ asOf: new Date('2026-12-04T00:00:00Z'), regime: 'risk_on', score: 0.8 }) } }
    const r = await compareRegimeTiming({ prismaClient, session: '2026-12-07', fetchRegime: async () => ({ ok: true, json: { asOf: '2026-12-07', regime: 'risk_off', score: -0.2 } }) })
    expect(r).toMatchObject({ status: 'completed', sameAsOf: false, sameRegime: false,
      clockSnapshot: { asOf: '2026-12-04', regime: 'risk_on' }, afterEngine: { asOf: '2026-12-07', regime: 'risk_off' } })
    expect(upsert).not.toHaveBeenCalled()
    expect((await compareRegimeTiming({ prismaClient, session: 's', fetchRegime: async () => ({ ok: false, status: 503 }) })).status).toBe('skipped')
  })
})

describe('engine read meter', () => {
  beforeEach(() => resetEngineReadMeter())

  it('counts outermost calls by outcome and leaves results and errors unchanged', async () => {
    const client = meterClient({
      async a() { return client.b() },
      async b() { return 7 },
      async c() { throw new Error('nope') }
    })
    expect(await client.a()).toBe(7)
    await expect(client.c()).rejects.toThrow('nope')
    expect(await client.b()).toBe(7)
    const counts = Object.fromEntries(pendingEngineReads().map(r => [`${r.method}:${r.outcome}`, r.count]))
    expect(counts).toEqual({ 'a:ok': 1, 'c:error': 1, 'b:ok': 1 })
  })

  it('flushes as increments and keeps rows that failed to write', async () => {
    const client = meterClient({ async x() { return 1 }, async y() { return 2 } })
    await client.x(); await client.x(); await client.y()
    const upsert = vi.fn(async ({ where }) => { if (where.day_process_method_outcome.method === 'y') throw new Error('db') })
    expect(await flushEngineReads({ engineReadDay: { upsert } }, { process: 'worker' })).toBe(1)
    expect(upsert.mock.calls[0][0]).toMatchObject({ create: { method: 'x', process: 'worker', count: 2 }, update: { count: { increment: 2 } } })
    expect(pendingEngineReads().map(r => [r.method, r.count])).toEqual([['y', 1]])
  })
})

describe('schedule report', () => {
  it('reports declared jobs, readiness, freshness, history and regime comparisons', async () => {
    const db = createMemoryPrisma()
    db.marketRegime = { findFirst: async () => ({ asOf: new Date('2026-12-04T00:00:00Z'), regime: 'risk_on', createdAt: new Date('2026-12-07T21:15:00Z') }) }
    await db.scheduledJobRun.create({ data: { id: 'r1', jobId: 'regime_timing_shadow', session: '2026-12-07', attempt: 1, status: 'completed', startedAt: NOW(),
      details: { clockSnapshot: { asOf: '2026-12-04', regime: 'risk_on' }, afterEngine: { asOf: '2026-12-07', regime: 'risk_on' }, sameAsOf: false, sameRegime: true } } })
    const rep = await scheduleReport({ prisma: db, engine: { getLatestSession: async () => session('2026-12-07', allReady) }, now: NOW })
    expect(rep.contract).toBe('tradeloom-schedule/v1')
    expect(rep.expectedSession).toBe('2026-12-07')
    expect(rep.readiness.research_workflows.ready).toBe(true)
    expect(rep.readiness.original_source_research).toBeUndefined()
    expect(rep.freshness.regimeSnapshot).toMatchObject({ asOf: '2026-12-04', behindExpected: true })
    expect(rep.freshness.alphaEngine).toMatchObject({ latestSession: '2026-12-07', current: true })
    expect(rep.regimeTiming).toMatchObject({ sessions: 1, differentRegime: 0 })
    expect(rep.jobs.regime_timing_shadow.recentRuns[0].status).toBe('completed')
  })

  it('serves /schedule', async () => {
    const app = fastify()
    app.register(routes, { engine: { getLatestSession: async () => session('2026-12-07', allReady) }, cache: cache(), sessionCache: cache(),
      prisma: createMemoryPrisma(), scheduleCache: cache() })
    const res = await app.inject({ method: 'GET', url: '/schedule' })
    expect(res.statusCode).toBe(200)
    expect(res.json().data.contract).toBe('tradeloom-schedule/v1')
  })
})

describe('research outcome classification (P4)', () => {
  it('separates executed, abstained, no new evidence, paused and failed runs per analyst', async () => {
    const { classifyRuns, outcomeOf } = await import('../../src/jobs/researchOutcomes.js')
    const { totals, handles } = classifyRuns([
      { handle: 'claire', status: 'paused_discipline_redesign' },
      { handle: 'eleanor', symbol: 'AAPL', status: 'published' },
      { handle: 'eleanor', symbol: 'MSFT', status: 'not_published_no_substantive_change' },
      { handle: 'maya', symbol: 'AAPL', status: 'skipped_no_new_evidence' },
      { handle: 'adrian', symbol: 'AAPL', status: 'rejected' },
      { handle: 'victor', symbol: 'MACRO', status: 'error', reason: 'BLS 503' },
      { handle: 'julian', status: 'something_new' }
    ])
    const by = Object.fromEntries(handles.map(h => [h.handle, h]))
    expect(by.claire.outcome).toBe('paused')
    expect(by.eleanor.outcome).toBe('executed')
    expect(by.eleanor.outcomes).toEqual({ executed: 1, abstained: 1 })
    expect(by.maya.outcome).toBe('no_new_evidence')
    expect(by.adrian.outcome).toBe('abstained')
    expect(by.victor).toMatchObject({ outcome: 'failed', reasons: ['BLS 503'] })
    expect(by.julian.outcome).toBe('unknown')
    expect(totals).toEqual({ executed: 1, abstained: 1, no_new_evidence: 1, paused: 1, failed: 1, unknown: 1 })
    expect(outcomeOf('budget_blocked')).toBe('blocked')
    expect(outcomeOf('skipped')).toBe('not_scheduled')
  })

  it('stores classified outcomes, not the run log, in the research history rows', async () => {
    const { runScheduledResearch } = await import('../../src/jobs/scheduledResearch.js')
    const rows = []
    const prismaClient = {
      scheduledJobRun: {
        create: async ({ data }) => { rows.push({ id: rows.length + 1, ...data }); return rows.at(-1) },
        update: async ({ where, data }) => Object.assign(rows.find(r => r.id === where.id), data)
      }
    }
    const engine = { getLatestSession: async () => ({ session: '2026-12-04', status: 'complete' }) }
    const out = await runScheduledResearch({
      engine, prismaClient, env: { ENABLE_RESEARCH_WORKFLOWS: 'true' }, provider: {}, log: { log() {}, warn() {} },
      now: () => new Date('2026-12-07T00:30:00Z'), sleep: async () => {},
      runOriginalSource: async () => ({ status: 'ran', session: '2026-12-04', runs: [{ handle: 'maya', symbol: 'AAPL', status: 'skipped_no_new_evidence' }] }),
      runAnalysts: async () => ({ status: 'ran', session: '2026-12-04', grading: { status: 'ok', graded: [1, 2] }, runs: [{ handle: 'claire', status: 'paused_discipline_redesign' }] }),
      compareRegime: async () => ({ status: 'skipped' })
    })
    expect(out.originalSource.outcomes.totals).toEqual({ no_new_evidence: 1 })
    const analystsRow = rows.find(r => r.jobId === 'research_workflows' && r.status === 'completed')
    expect(analystsRow.details.outcomes.handles).toEqual([{ handle: 'claire', outcome: 'paused', statuses: { paused_discipline_redesign: 1 } }])
    expect(analystsRow.details.grading).toEqual({ status: 'ok', recorded: 2 })
    expect(rows.find(r => r.jobId === 'original_source_research').details.outcomes.totals).toEqual({ no_new_evidence: 1 })
  })
})

describe('night-1 findings (P4)', () => {
  it('counts a 404 from Alpha Engine as not_found, apart from errors', async () => {
    const { meterClient, pendingEngineReads, resetEngineReadMeter, readOutcomeOf } = await import('../../src/clients/engineReadMeter.js')
    resetEngineReadMeter()
    const client = meterClient({
      async getDailyBars() { const e = new Error('Alpha Engine 404'); e.statusCode = 404; throw e },
      async getQuote() { const e = new Error('Alpha Engine unreachable'); e.statusCode = 502; throw e }
    })
    await client.getDailyBars().catch(() => {})
    await client.getQuote().catch(() => {})
    const rows = pendingEngineReads()
    expect(rows.find(r => r.method === 'getDailyBars').outcome).toBe('not_found')
    expect(rows.find(r => r.method === 'getQuote').outcome).toBe('error')
    expect(readOutcomeOf({ statusCode: 404 })).toBe('not_found')
    resetEngineReadMeter()
  })

  it('reports not_found reads apart from errors in observed usage', async () => {
    const { observedReads } = await import('../../src/services/evidence/evidenceUsage.js')
    const prisma = { engineReadDay: { findMany: async () => [
      { day: '2026-12-07', process: 'api', method: 'getDailyBars', outcome: 'ok', count: 5 },
      { day: '2026-12-07', process: 'api', method: 'getDailyBars', outcome: 'not_found', count: 7 },
      { day: '2026-12-07', process: 'api', method: 'getDailyBars', outcome: 'error', count: 1 }
    ] } }
    const { days: [d] } = await observedReads(prisma)
    expect(d).toMatchObject({ reads: 5, notFound: 7, errors: 1 })
    expect(d.byMethod.getDailyBars).toEqual({ reads: 5, notFound: 7, errors: 1 })
  })

  it('records the regime snapshot session and each as-of', async () => {
    const { regimeSnapshotSummary } = await import('../../src/jobs/scheduler.js')
    const out = regimeSnapshotSummary([{ symbol: 'SPY', asOf: new Date('2026-12-04T00:00:00Z'), regime: 'risk_off', upserted: true }], new Date('2026-12-07T21:15:00Z'))
    // 4:15 PM ET is before the calendar's 4:30 PM settlement cutoff, so the snapshot's session is the prior one:
    // by construction the clock snapshot can never capture the day it runs on.
    expect(out).toEqual({ status: 'ran', session: '2026-12-04', snapshots: { SPY: { asOf: '2026-12-04', regime: 'risk_off', upserted: true } } })
  })
})
