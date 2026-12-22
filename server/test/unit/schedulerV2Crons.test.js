import { afterEach, describe, expect, it, vi } from 'vitest'

const scheduled = []
vi.mock('node-cron', () => ({ default: { schedule: (expr, fn, opts) => { scheduled.push({ expr, opts }); return { stop() {} } } } }))
vi.mock('../../src/jobs/marketDataJob.js', () => ({ startMarketDataJob: vi.fn() }))
vi.mock('../../src/jobs/simulationProcessingJob.js', () => ({ startSimulationProcessingJob: vi.fn() }))

const { V2_FEED_HEALTH_CRON } = await import('../../src/jobs/jobGraph.js')

const saved = process.env.ENABLE_AI_SCHEDULER
afterEach(() => {
  if (saved === undefined) delete process.env.ENABLE_AI_SCHEDULER
  else process.env.ENABLE_AI_SCHEDULER = saved
})

describe('v2 crons are independent of ENABLE_AI_SCHEDULER', () => {
  it('arms the v2 feed health check with the AI scheduler off, and nothing legacy', async () => {
    vi.resetModules()
    scheduled.length = 0
    process.env.ENABLE_AI_SCHEDULER = 'false'
    const { startSchedulers, BACKFILL_RECONCILER_CRON } = await import('../../src/jobs/scheduler.js')

    expect(await startSchedulers()).toBe(false)
    expect(scheduled.map((s) => s.expr)).toEqual([...V2_FEED_HEALTH_CRON])
    expect(scheduled.every((s) => s.opts?.timezone === 'America/New_York')).toBe(true)
    expect(scheduled.map((s) => s.expr)).not.toContain(BACKFILL_RECONCILER_CRON)
  })

  it('arms the v2 feed health check exactly once when the AI scheduler is on', async () => {
    vi.resetModules()
    scheduled.length = 0
    delete process.env.ENABLE_AI_SCHEDULER
    const { startSchedulers, startV2Crons } = await import('../../src/jobs/scheduler.js')

    await startSchedulers()
    await startV2Crons()
    const feed = scheduled.filter((s) => V2_FEED_HEALTH_CRON.includes(s.expr))
    expect(feed).toHaveLength(V2_FEED_HEALTH_CRON.length)
  })
})
