import { startSimulationProcessingJob } from './simulationProcessingJob.js'
import { startMarketDataJob } from './marketDataJob.js'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runRegimeSnapshot } from './regimeSnapshotJob.js'
import { runAiPaperFleet } from './aiPaperFleetJob.js'
import { runResearchPartnerMonitorJob } from './researchPartnerMonitorJob.js'
import { AI_FLEET_CLOCK } from '../services/ai/aiFleetClock.js'
import prisma from '../loaders/prisma.js'
import { trackJob } from './jobRuns.js'
import { getExpectedCompletedExchangeSession } from '../utils/marketCalendar.js'
import { runFeedHealthCheck, isCheckTime, FEED_HEALTH_JOB } from '../v2/feedHealth.js'
import { V2_FEED_HEALTH_CRON } from './jobGraph.js'

// P4: record every scheduled execution (ScheduledJobRun); the job itself, its result and its errors are unchanged.
const tracked = (jobId, run) => () => trackJob(prisma, { jobId }, run)

export const REGIME_SNAPSHOT_CRON = '15 16 * * 1-5'
export const RESEARCH_MONITOR_CRON = '20 17 * * 1-5'
export const BROKER_RECONCILE_PREOPEN_CRON = '20 9 * * 1-5'
export const BROKER_RECONCILE_POSTCLOSE_CRON = '10 16 * * 1-5'
export const BACKFILL_RECONCILER_CRON = '0 2 * * *'
const TASK_TIMEZONE = 'America/New_York'
const DEFAULT_SYMBOLS = ['SPY']
let researchMonitorArmed = false
export const TASK_CONTROL_FILE = join(dirname(fileURLToPath(import.meta.url)), '../../data/task-controls.json')

function applySavedTaskControls() {
  try {
    const saved = JSON.parse(readFileSync(TASK_CONTROL_FILE, 'utf8'))
    const flag = saved.ENABLE_RESEARCH_PARTNER_MONITORING
    if (flag === 'true' || flag === 'false') process.env.ENABLE_RESEARCH_PARTNER_MONITORING = flag
  } catch {
    // No saved research-monitor flag.
  }
}

export function saveResearchMonitorEnabled(enabled) {
  process.env.ENABLE_RESEARCH_PARTNER_MONITORING = enabled ? 'true' : 'false'
  mkdirSync(dirname(TASK_CONTROL_FILE), { recursive: true })
  let saved = {}
  try { saved = JSON.parse(readFileSync(TASK_CONTROL_FILE, 'utf8')) } catch { saved = {} }
  saved.ENABLE_RESEARCH_PARTNER_MONITORING = process.env.ENABLE_RESEARCH_PARTNER_MONITORING
  writeFileSync(TASK_CONTROL_FILE, JSON.stringify(saved))
}

function armResearchMonitor(cron) {
  if (researchMonitorArmed || process.env.ENABLE_RESEARCH_PARTNER_MONITORING !== 'true') return
  researchMonitorArmed = true
  cron.schedule(RESEARCH_MONITOR_CRON, () => tracked('research_partner_monitor', () => runResearchPartnerMonitorJob())().catch((err) => {
    console.error('[scheduler] Research Partner monitor failed:', err?.message ?? err)
  }), { timezone: TASK_TIMEZONE })
}

export async function ensureResearchMonitorScheduled() {
  if (process.env.ENABLE_RESEARCH_PARTNER_MONITORING !== 'true' || researchMonitorArmed) return
  try {
    armResearchMonitor((await import('node-cron')).default)
  } catch {
    researchMonitorArmed = true
    startFallbackResearchPartnerMonitorScheduler()
  }
}
// [hour, minute] America/New_York. After Alpha Engine's ~22:00 UTC daily-bar refresh in both EST and EDT.
export const AI_POST_CLOSE_TIMES = [[18, 30], [20, 30]]

// Backfill reconciler function
async function runBackfillReconciler() {
  try {
    const { runBackfillReconciler } = await import('./backfillReconcilerJob.js')
    await runBackfillReconciler()
  } catch (error) {
    console.error('[scheduler] backfill reconciler failed:', error)
  }
}

let v2CronsArmed = false

/**
 * CadenceDesk (v2) crons. Armed on every API start, independent of ENABLE_AI_SCHEDULER, so turning the
 * legacy AI fleet off never silences the desk's own checks. Returns whether they are armed.
 */
export async function startV2Crons({ loadCron = async () => (await import('node-cron')).default } = {}) {
  if (v2CronsArmed) return true
  let cron
  try {
    cron = await loadCron()
  } catch {
    console.warn('[scheduler] node-cron not available; v2 feed health check not scheduled')
    return false
  }
  // v2 price-worker health: 10 min after the open and 10 min before the close; pass/fail lands in ScheduledJobRun.
  for (const expr of V2_FEED_HEALTH_CRON) {
    cron.schedule(expr, () => {
      if (!isCheckTime(new Date())) return
      tracked(FEED_HEALTH_JOB, () => runFeedHealthCheck(prisma))().catch((err) => console.error('[scheduler] v2 feed health check failed:', err?.message ?? err))
    }, { timezone: TASK_TIMEZONE })
  }
  v2CronsArmed = true
  console.log('[scheduler] v2 feed health check scheduled (independent of ENABLE_AI_SCHEDULER)')
  return true
}

/**
 * Starts background schedulers for the API server process.
 *
 * Primary behavior (preferred):
 * - If `node-cron` is available, schedule:
 *   - 9:50 AM ET Mon–Fri → fleet open pass (settle queued simulated orders)
 *   - 4:15 PM ET Mon–Fri → `runRegimeSnapshot(['SPY'])`
 *   - 6:30 PM and 8:30 PM ET Mon–Fri → fleet close pass (research enabled simulated AI bots)
 *   - 2:00 AM ET Daily → `runBackfillReconciler()`
 *
 * Authoritative guard:
 * - Controlled by `ENABLE_AI_SCHEDULER` (defaults to true; set to false to disable).
 * - The legacy backfill reconciler (TradeMetricFact for legacy Executions) stays behind it.
 * - The v2 crons (`startV2Crons`) are not behind it.
 *
 * Fallback behavior:
 * - If `node-cron` is not installed, uses a simple setTimeout-based scheduler
 *   for the same wall-clock times in America/New_York.
 */
export async function startSchedulers() {
  startMarketDataJob()
  startSimulationProcessingJob()
  applySavedTaskControls()
  // CadenceDesk crons run whatever ENABLE_AI_SCHEDULER says: that flag only governs the legacy AI/research jobs.
  await startV2Crons()
  if (process.env.ENABLE_AI_SCHEDULER === 'false') {
    console.log('[scheduler] AI scheduler disabled by ENABLE_AI_SCHEDULER=false')
    return false
  }

  const started = await startCronSchedulers().catch((err) => {
    console.warn('[scheduler] cron failed to start:', err?.message ?? err)
    return false
  })

  if (!started) {
    console.warn('[scheduler] using fallback scheduler (node-cron not available)')
    startFallbackFleetScheduler('open', [[AI_FLEET_CLOCK.open.hour, AI_FLEET_CLOCK.open.minute]])
    startFallbackRegimeScheduler()
    startFallbackFleetScheduler('close', AI_POST_CLOSE_TIMES)
    if (process.env.ENABLE_RESEARCH_PARTNER_MONITORING === 'true') {
      researchMonitorArmed = true
      startFallbackResearchPartnerMonitorScheduler()
    }
  }
}

async function startCronSchedulers() {
  let cron
  try {
    cron = (await import('node-cron')).default
  } catch {
    return false
  }

  cron.schedule(AI_FLEET_CLOCK.open.cron, () => tracked('ai_fleet_open', () => runAiPaperFleet({ pass: 'open' }))().catch(err => {
    console.error('[scheduler] AI fleet open pass error:', err?.message ?? err)
  }), { timezone: AI_FLEET_CLOCK.timezone })

  // Once daily at 4:15 PM ET, Mon–Fri.
  cron.schedule(REGIME_SNAPSHOT_CRON, () => tracked('regime_snapshot', () => runRegimeSnapshot(DEFAULT_SYMBOLS).then(regimeSnapshotSummary))().catch(err => {
    console.error('[scheduler] regime snapshot error:', err?.message ?? err)
  }), {
    timezone: 'America/New_York'
  })

  // Bars publish around 22:00 UTC. Research then, and retry later. The close pass is idempotent per session.
  for (const [hour, minute] of AI_POST_CLOSE_TIMES) {
    cron.schedule(`${minute} ${hour} * * 1-5`, () => tracked('ai_fleet_close', () => runAiPaperFleet({ pass: 'close' }))().catch(err => {
      console.error('[scheduler] AI fleet close pass error:', err?.message ?? err)
    }), { timezone: AI_FLEET_CLOCK.timezone })
  }

  // Research workflows (theses, questions, findings) for the platform personalities. Opt-in.
  if (process.env.ENABLE_RESEARCH_WORKFLOWS === 'true') {
    // P4: original-source research starts at once; the Alpha Engine analysts wait for readiness (bounded retries).
    cron.schedule('30 19 * * 1-5', () => import('./scheduledResearch.js')
      .then(m => m.runScheduledResearch())
      .then(r => console.log('[scheduler] research:', JSON.stringify(r)))
      .catch(err => console.error('[scheduler] research workflows error:', err?.message ?? err)), { timezone: 'America/New_York' })
    console.log('[scheduler] research workflows scheduled (7:30 PM ET, Mon–Fri; analysts wait for Alpha Engine readiness)')
  }

  // Read-only evidence checks are separately opt-in, never paid LLM calls.
  if (process.env.ENABLE_RESEARCH_PARTNER_MONITORING === 'true') {
    armResearchMonitor(cron)
  }

  // Opt-in scheduled brokerage reconciliation & drift quarantine sweeps (pre-open & post-close)
  if (process.env.ENABLE_BROKER_RECONCILIATION_CRON === 'true') {
    const runFleetSync = async () => {
      const { reconcileBrokerFleet } = await import('../services/brokerReconciliationService.js')
      await reconcileBrokerFleet()
    }
    cron.schedule(BROKER_RECONCILE_PREOPEN_CRON, () => runFleetSync().catch(err => {
      console.error('[scheduler] pre-open broker reconciliation failed:', err?.message ?? err)
    }), { timezone: 'America/New_York' })
    cron.schedule(BROKER_RECONCILE_POSTCLOSE_CRON, () => runFleetSync().catch(err => {
      console.error('[scheduler] post-close broker reconciliation failed:', err?.message ?? err)
    }), { timezone: 'America/New_York' })
  }

  // Once daily at 2:00 AM ET, every day.
  cron.schedule(BACKFILL_RECONCILER_CRON, () => tracked('backfill_reconciler', () => runBackfillReconciler())().catch(() => {}), {
    timezone: 'America/New_York'
  })
  console.log('[scheduler] AI fleet open pass scheduled (9:50 AM ET, Mon–Fri)')
  console.log('[scheduler] regime snapshot cron scheduled (4:15 PM ET, Mon–Fri)')
  console.log('[scheduler] AI fleet close pass scheduled (6:30 PM and 8:30 PM ET, Mon–Fri)')
  console.log('[scheduler] backfill reconciler cron scheduled (2:00 AM ET, daily)')
  return true
}

function startFallbackFleetScheduler(pass, times) {
  for (const [hour, minute] of times) {
    const scheduleNext = () => {
      setTimeout(async () => {
        try {
          await runAiPaperFleet({ pass })
        } catch (err) {
          console.error(`[scheduler] fallback AI fleet ${pass} failed:`, err?.message ?? err)
        } finally {
          scheduleNext()
        }
      }, msUntilNextEasternWeekdayTime(hour, minute))
    }
    scheduleNext()
  }
  console.log(`[scheduler] fallback AI fleet ${pass} armed`)
}

function startFallbackRegimeScheduler() {
  const scheduleNext = () => {
    const delayMs = msUntilNextEasternWeekdayTime(16, 15)
    setTimeout(async () => {
      try {
        await runRegimeSnapshot(DEFAULT_SYMBOLS)
      } catch (err) {
        // runRegimeSnapshot never throws by contract, but keep the scheduler resilient.
        console.error('[scheduler] regime snapshot unexpected error:', err?.message ?? err)
      } finally {
        scheduleNext()
      }
    }, delayMs)
  }

  scheduleNext()
  console.log('[scheduler] fallback regime scheduler armed (4:15 PM ET, Mon–Fri)')
}

// Compute ms until next Mon–Fri at HH:MM in America/New_York.
function msUntilNextEasternWeekdayTime(targetHour, targetMinute) {
  const now = new Date()

  // Represent "now" as a Date whose clock fields match America/New_York.
  const nyNow = new Date(now.toLocaleString('en-US', { timeZone: 'America/New_York' }))

  const nyTarget = new Date(nyNow)
  nyTarget.setHours(targetHour, targetMinute, 0, 0)

  // Advance to the next valid weekday/time in NY.
  while (nyTarget <= nyNow || isWeekend(nyTarget)) {
    nyTarget.setDate(nyTarget.getDate() + 1)
    nyTarget.setHours(targetHour, targetMinute, 0, 0)
  }

  const ms = nyTarget.getTime() - nyNow.getTime()
  return Number.isFinite(ms) ? Math.max(1_000, ms) : 60_000
}

function isWeekend(d) {
  const day = d.getDay() // local representation of NY wall-clock
  return day === 0 || day === 6
}

function startFallbackResearchPartnerMonitorScheduler() {
  const scheduleNext = () => {
    setTimeout(async () => {
      try { await runResearchPartnerMonitorJob() }
      catch (error) { console.error('[scheduler] research monitoring failed:', error?.message ?? error) }
      finally { scheduleNext() }
    }, msUntilNextEasternWeekdayTime(17,20))
  }
  scheduleNext()
}

/** History summary for a regime snapshot: the session it ran for and each symbol's as-of (shows any lag). */
export function regimeSnapshotSummary(results = [], now = new Date()) {
  const day = v => (v instanceof Date ? v.toISOString() : String(v ?? '')).slice(0, 10) || null
  return {
    status: 'ran', session: getExpectedCompletedExchangeSession(now),
    snapshots: Object.fromEntries((results ?? []).filter(r => r?.symbol).map(r => [r.symbol, { asOf: day(r.asOf), regime: r.regime ?? null, upserted: !!r.upserted }]))
  }
}
