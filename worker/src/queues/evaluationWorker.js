import { createHash, randomUUID } from 'node:crypto'
import prisma from '../db/prisma.js'
import { log } from '../logger.js'
import { evaluateBot } from '../engine/botEngine.js'
import { priceCache } from '../market/priceCache.js'
import { engineClient } from '../../../server/src/clients/engine.js'
import { simulationConfigForUser, withSimulation } from '../../../server/src/services/simulationService.js'
import { readEmergencyStop } from '../../../server/src/services/emergencyStopService.js'
import { withEvaluation } from './evaluationContext.js'

const key = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const pending = ['queued', 'retry', 'running']
const terminal = (status, outcome, now) => ({ status, outcome, completedAt: now, leaseToken: null, leaseExpiresAt: null, activeScheduleId: null })

/** Durable simulation scheduler; all network/evaluation work happens outside DB transactions. */
export class EvaluationWorker {
  constructor({ db = prisma, now = () => new Date(), intervalMs = Number(process.env.REPLAY_TICK_MS ?? 30_000),
    leaseMs = 60_000, maxAttempts = 3, retryMs = 5_000, catchupLimit = 20, evaluate = evaluateBot,
    sessionClose = (ticker, session) => engineClient.getSessionClose(ticker, session) } = {}) {
    if (!Number.isInteger(intervalMs) || intervalMs < 1000 || intervalMs > 86_400_000) throw new Error('invalid_evaluation_interval')
    if (!(leaseMs > 0) || !(maxAttempts > 0) || !(retryMs >= 0) || !(catchupLimit > 0)) throw new Error('invalid_evaluation_worker_config')
    Object.assign(this, { db, now, intervalMs, leaseMs, maxAttempts, retryMs, catchupLimit, evaluate, sessionClose })
    this.stopping = false
  }

  async schedule() {
    const now = this.now()
    const bots = await this.db.bot.findMany({ where: { enabled: true, deletedAt: null } })
    const desired = new Set()
    for (const bot of bots) {
      for (const ticker of new Set((bot.config?.tickers ?? []).map((t) => String(t).toUpperCase()))) {
        if (!/^[A-Z][A-Z0-9.-]{0,19}$/.test(ticker)) continue
        const id = `sch_${key(bot.id, ticker)}`
        desired.add(id)
        try {
          await this.db.evaluationSchedule.create({ data: { id, botId: bot.id, userId: bot.userId, ticker,
            intervalMs: this.intervalMs, nextDueAt: now, enabled: true } })
        } catch (err) { if (err.code !== 'P2002') throw err }
        // Resume begins at the next observed cycle; paused time isn't trading eligibility.
        await this.db.evaluationSchedule.updateMany({ where: { id, enabled: false, userId: bot.userId }, data: { enabled: true, nextDueAt: now } })
      }
    }
    const schedules = await this.db.evaluationSchedule.findMany({ where: { enabled: true } })
    for (const schedule of schedules) {
      if (!desired.has(schedule.id)) {
        await this.db.evaluationSchedule.updateMany({ where: { id: schedule.id }, data: { enabled: false } })
        await this.db.evaluationJob.updateMany({ where: { scheduleId: schedule.id, status: { in: ['queued', 'retry'] } }, data: terminal('skipped', 'schedule_disabled', now) })
        continue
      }
      // Bounded catch-up preserves the cursor; overdue slots remain visible and are
      // materialized on subsequent passes rather than silently discarded.
      let cursor = schedule.nextDueAt
      for (let n = 0; cursor <= now && n < this.catchupLimit; n++) {
        const next = new Date(cursor.getTime() + schedule.intervalMs)
        const advanced = await this.db.$transaction(async (tx) => {
          const changed = await tx.evaluationSchedule.updateMany({ where: { id: schedule.id, enabled: true, nextDueAt: cursor }, data: { nextDueAt: next } })
          if (!changed.count) return false
          await tx.evaluationJob.create({ data: { id: `evj_${key(schedule.id, cursor.toISOString())}`,
            scheduleId: schedule.id, botId: schedule.botId, userId: schedule.userId, ticker: schedule.ticker,
            scheduledFor: cursor, availableAt: cursor, status: 'queued' } })
          return true
        })
        if (!advanced) break
        cursor = next
      }
    }
  }

  async recover() {
    const now = this.now()
    const expired = await this.db.evaluationJob.findMany({ where: { status: 'running', leaseExpiresAt: { lte: now } }, take: 100 })
    for (const job of expired) {
      const execution = await this.db.execution.findUnique({ where: { evaluationJobId: job.id } })
      const data = execution ? terminal('succeeded', 'execution_recovered', now)
        : job.attempts >= this.maxAttempts ? { ...terminal('failed', 'attempts_exhausted', now), lastError: 'worker_lease_expired' }
        : { status: 'retry', availableAt: now, leaseToken: null, leaseExpiresAt: null, activeScheduleId: null, lastError: 'worker_lease_expired' }
      await this.db.evaluationJob.updateMany({ where: { id: job.id, status: 'running', leaseToken: job.leaseToken, leaseExpiresAt: { lte: now } }, data })
    }
  }

  async claim() {
    const now = this.now()
    const candidates = await this.db.evaluationJob.findMany({ where: { status: { in: ['queued', 'retry'] }, availableAt: { lte: now } }, orderBy: { scheduledFor: 'asc' }, take: 100 })
    for (const job of candidates) {
      // Preserve order per bot/symbol, including an earlier job waiting for its retry.
      const earlier = await this.db.evaluationJob.findFirst({ where: { scheduleId: job.scheduleId, scheduledFor: { lt: job.scheduledFor }, status: { in: pending } } })
      if (earlier) continue
      const token = randomUUID()
      try {
        const won = await this.db.evaluationJob.updateMany({ where: { id: job.id, status: { in: ['queued', 'retry'] }, availableAt: { lte: now } }, data: {
          status: 'running', attempts: { increment: 1 }, leaseToken: token, leaseExpiresAt: new Date(now.getTime() + this.leaseMs),
          lastStartedAt: now, activeScheduleId: job.scheduleId
        } })
        if (won.count) return { ...job, status: 'running', attempts: job.attempts + 1, leaseToken: token }
      } catch (err) { if (err.code !== 'P2002') throw err } // another slot owns this schedule
    }
    return null
  }

  owned(job) { return { id: job.id, status: 'running', leaseToken: job.leaseToken, leaseExpiresAt: { gt: this.now() } } }

  async renew(job) {
    const changed = await this.db.evaluationJob.updateMany({ where: this.owned(job), data: { leaseExpiresAt: new Date(this.now().getTime() + this.leaseMs) } })
    return changed.count === 1
  }

  async process(job, { heartbeat = true } = {}) {
    const context = { ...job, now: this.now, outcome: 'no_trade' }
    const timer = heartbeat ? setInterval(() => this.renew(job).catch((err) => log.error({ error: err.message, jobId: job.id }, 'evaluation_renew_failed')), Math.max(10, Math.floor(this.leaseMs / 3))) : null
    try {
      const existing = await this.db.execution.findUnique({ where: { evaluationJobId: job.id } })
      if (existing) context.outcome = 'execution_recovered'
      else {
        const bot = await this.db.bot.findUnique({ where: { id: job.botId } })
        const owner = await this.db.user.findUnique({ where: { id: job.userId } })
        if (!bot?.enabled || bot.deletedAt || bot.userId !== job.userId || !bot.config?.tickers?.some((t) => String(t).toUpperCase() === job.ticker)) {
          await this.db.evaluationJob.updateMany({ where: this.owned(job), data: terminal('skipped', 'bot_not_eligible', this.now()) })
          return
        }
        if (!owner || readEmergencyStop(owner.riskSettings).active) {
          await this.db.evaluationJob.updateMany({ where: this.owned(job), data: terminal('skipped', 'emergency_stop', this.now()) })
          return
        }
        const config = await simulationConfigForUser(job.userId, { prismaClient: this.db })
        if (!config.enabled) throw new Error('simulation_not_configured')
        const price = await this.sessionClose(job.ticker, config.session)
        if (price?.session !== config.session || !Number.isFinite(Number(price.close)) || !(Number(price.close) > 0)) throw new Error('replay_price_unavailable')
        if (!(await this.renew(job))) throw new Error('evaluation_lease_lost')
        bot.rules = await this.db.botRule.findMany({ where: { botId: bot.id, enabled: true } })
        await withEvaluation(context, () => withSimulation(config, async () => {
          priceCache.set(job.ticker, { last: Number(price.close), bid: Number(price.close), ask: Number(price.close) })
          await this.evaluate(bot, job.ticker)
        }))
        if (/unavailable|missing_snapshot|stale|unverified/.test(context.outcome)) throw new Error(context.outcome)
      }
      const execution = await this.db.execution.findUnique({ where: { evaluationJobId: job.id } })
      await this.db.evaluationJob.updateMany({ where: this.owned(job), data: terminal('succeeded', execution ? 'execution_created' : context.outcome, this.now()) })
    } catch (err) {
      // Audit/logging failure after insertion must never cause a second execution.
      const execution = await this.db.execution.findUnique({ where: { evaluationJobId: job.id } })
      const data = execution ? terminal('succeeded', 'execution_recovered', this.now())
        : job.attempts >= this.maxAttempts ? terminal('failed', 'attempts_exhausted', this.now())
        : { status: 'retry', availableAt: new Date(this.now().getTime() + this.retryMs * 2 ** (job.attempts - 1)), leaseToken: null, leaseExpiresAt: null, activeScheduleId: null }
      await this.db.evaluationJob.updateMany({ where: this.owned(job), data: { ...data, lastError: String(err.message).slice(0, 2000) } })
    } finally { if (timer) clearInterval(timer) }
  }

  async runOnce() {
    await this.recover()
    const job = await this.claim()
    if (!job) return false
    await this.process(job)
    return true
  }

  async start() {
    this.stopping = false
    let lastSchedule = 0
    while (!this.stopping) {
      try {
        if (Date.now() - lastSchedule >= 1000) { await this.schedule(); lastSchedule = Date.now() }
        if (await this.runOnce()) continue
      } catch (err) { log.error({ error: err.message }, 'evaluation_worker_error') }
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }
  stop() { this.stopping = true }
}
