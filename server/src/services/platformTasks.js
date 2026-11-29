import {
  AI_POST_CLOSE_TIMES,
  BACKFILL_RECONCILER_CRON,
  BROKER_RECONCILE_POSTCLOSE_CRON,
  BROKER_RECONCILE_PREOPEN_CRON,
  REGIME_SNAPSHOT_CRON,
  RESEARCH_MONITOR_CRON,
  ensureResearchMonitorScheduled,
  saveResearchMonitorEnabled
} from '../jobs/scheduler.js'
import { AI_FLEET_CLOCK } from './ai/aiFleetClock.js'
import prismaClient from '../loaders/prisma.js'

const WEEKDAYS = 'America/New_York'
const CLOSE_LABEL = AI_POST_CLOSE_TIMES.map(([hour, minute]) => {
  const marker = hour >= 12 ? 'p.m.' : 'a.m.'
  const shown = hour % 12 || 12
  return `${shown}:${String(minute).padStart(2, '0')} ${marker} ET`
}).join(' and ')

function iso(value) {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function freshness(enabled, lastRun, staleHours) {
  if (!enabled) return 'inactive'
  if (!lastRun) return 'empty'
  const age = (Date.now() - new Date(lastRun).getTime()) / 36e5
  return age > staleHours ? 'stale' : 'current'
}

function task(id, schedule, { enabled, lastRun = null, lastResult = null, total = null, status, results = [], historyTable, historyColumns, controllable = false }) {
  return {
    id,
    task: id,
    schedule,
    last_run: lastRun,
    last_result: lastResult,
    total_runs: total,
    dataset_status: status ?? freshness(enabled, lastRun, 48),
    enabled,
    controllable,
    results,
    history_table: historyTable,
    history_columns: historyColumns
  }
}

async function counted(prisma, model, where) {
  try {
    const total = await prisma[model].count({ where })
    const last = await prisma[model].findFirst({ where, orderBy: { createdAt: 'desc' } })
    return { total, last, unavailable: false }
  } catch {
    return { total: null, last: null, unavailable: true }
  }
}

async function fleetTask(id, schedule, stage, enabled, prisma) {
  const found = await counted(prisma, 'botEvent', { detail: { contains: `[Pipeline: ${stage}]` } })
  const lastRun = iso(found.last?.createdAt)
  return task(id, schedule, {
    enabled,
    lastRun,
    lastResult: found.last?.metadata?.status ?? null,
    total: found.total,
    status: found.unavailable ? 'unavailable' : freshness(enabled, lastRun, 48),
    historyTable: 'bot_events',
    historyColumns: ['createdAt', 'status', 'stage', 'session', 'botId']
  })
}

export async function listPlatformTasks({ prisma = prismaClient, env = process.env, admin = false } = {}) {
  const schedulerOn = env.ENABLE_AI_SCHEDULER !== 'false'
  const open = await fleetTask('ai_fleet_open', `${AI_FLEET_CLOCK.open.label} weekdays`, 'pending_order_execution', schedulerOn, prisma)
  const close = await fleetTask('ai_fleet_close', `${CLOSE_LABEL} weekdays`, 'ai_research_decision', schedulerOn, prisma)
  const regime = await counted(prisma, 'marketRegime', {})
  const regimeRun = iso(regime.last?.createdAt)
  const monitor = await counted(prisma, 'researchMonitorEvent', {})
  const monitorRun = iso(monitor.last?.createdAt)
  const monitorOn = schedulerOn && env.ENABLE_RESEARCH_PARTNER_MONITORING === 'true'
  return [
    open,
    close,
    task('regime_snapshot', `${REGIME_SNAPSHOT_CRON} ${WEEKDAYS}`, {
      enabled: schedulerOn,
      lastRun: regimeRun,
      lastResult: regime.last?.regime ?? null,
      total: null,
      status: regime.unavailable ? 'unavailable' : freshness(schedulerOn, regimeRun, 48),
      results: [{ dataset: 'market_regimes', section: '' }],
      historyTable: 'market_regimes',
      historyColumns: ['createdAt', 'symbol', 'asOf', 'regime']
    }),
    task('research_partner_monitor', `${RESEARCH_MONITOR_CRON} ${WEEKDAYS}`, {
      enabled: monitorOn,
      lastRun: monitorRun,
      lastResult: monitor.last?.kind ?? null,
      total: monitor.total,
      status: monitor.unavailable ? 'unavailable' : freshness(monitorOn, monitorRun, 48),
      results: [{ dataset: 'research_monitor_events', section: '' }],
      historyTable: 'research_monitor_events',
      historyColumns: ['createdAt', 'kind', 'monitorId'],
      controllable: admin
    }),
    task('broker_reconciliation', `${BROKER_RECONCILE_PREOPEN_CRON} and ${BROKER_RECONCILE_POSTCLOSE_CRON} ${WEEKDAYS}`, {
      enabled: schedulerOn && env.ENABLE_BROKER_RECONCILIATION_CRON === 'true',
      historyTable: 'broker_reconciliation',
      historyColumns: []
    }),
    task('backfill_reconciler', `${BACKFILL_RECONCILER_CRON} ${WEEKDAYS}`, {
      enabled: schedulerOn,
      historyTable: 'backfill_reconciler',
      historyColumns: []
    })
  ]
}

export async function getPlatformTask(taskId, options = {}) {
  const found = (await listPlatformTasks(options)).find((item) => item.id === taskId)
  if (!found) return null
  const limit = Number(options.limit ?? 25)
  const offset = Number(options.offset ?? 0)
  const runs = await history(found, options.prisma ?? prismaClient, limit, offset)
  return { contract: 'research-console-read-v1', section: 'tasks', task: found, runs }
}

async function history(found, prisma, limit, offset) {
  const empty = { dataset_status: found.dataset_status, as_of: found.last_run, total: found.total_runs ?? 0, limit, offset, rows: [] }
  if (!found.history_columns.length) return { ...empty, total: found.total_runs }
  try {
    if (found.id === 'regime_snapshot') {
      const total = await prisma.marketRegime.count()
      const rows = await prisma.marketRegime.findMany({ orderBy: { createdAt: 'desc' }, skip: offset, take: limit })
      return { ...empty, total, rows: rows.map((row) => ({ createdAt: iso(row.createdAt), symbol: row.symbol, asOf: iso(row.asOf), regime: row.regime })) }
    }
    if (found.id === 'research_partner_monitor') {
      const total = await prisma.researchMonitorEvent.count()
      const rows = await prisma.researchMonitorEvent.findMany({ orderBy: { createdAt: 'desc' }, skip: offset, take: limit })
      return { ...empty, total, rows: rows.map((row) => ({ createdAt: iso(row.createdAt), kind: row.kind, monitorId: row.monitorId })) }
    }
    const where = { detail: { contains: `[Pipeline: ${found.id === 'ai_fleet_open' ? 'pending_order_execution' : 'ai_research_decision'}]` } }
    const total = await prisma.botEvent.count({ where })
    const rows = await prisma.botEvent.findMany({ where, orderBy: { createdAt: 'desc' }, skip: offset, take: limit })
    return {
      ...empty,
      total,
      rows: rows.map((row) => ({
        createdAt: iso(row.createdAt),
        status: row.metadata?.status ?? null,
        stage: row.metadata?.stage ?? null,
        session: row.metadata?.session ?? null,
        botId: row.botId
      }))
    }
  } catch {
    return { ...empty, dataset_status: 'unavailable', total: null, rows: [] }
  }
}

export async function setPlatformTaskEnabled(taskId, enabled) {
  if (taskId !== 'research_partner_monitor') return null
  saveResearchMonitorEnabled(enabled)
  await ensureResearchMonitorScheduled()
  return true
}
