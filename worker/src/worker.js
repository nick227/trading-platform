import { startUniverseSubscriptions, stopUniverseSubscriptions } from './market/universeSubscriptions.js'
import 'dotenv/config'
import os from 'os'
import prisma from './db/prisma.js'
import { startEngineReadMeter } from '../../server/src/clients/engineReadMeter.js'
import { AlpacaClient } from './broker/alpacaClient.js'
import { getMarketDataCredentials } from './market/marketCredentials.js'
import { startOrderWorker, stopOrderWorker, setInflightMap } from './queues/orderWorker.js'
import { initDataStream, onQuote, disconnect, ensureConnected, isConnected, dataStreamHealth } from './market/dataStream.js'
import { startQuoteSync, stopQuoteSync, quoteSyncHealth } from './market/quoteSync.js'
import { initCalendar, refreshCalendar, onMarketOpen, onMarketClose, getLastCalendarRefreshAt } from './market/calendar.js'
import { startBotEngine, stopBotEngine, onPriceTick, inflightMap } from './engine/botEngine.js'
import { log } from './logger.js'
import { currentSimSession, simulationConfig } from '../../server/src/services/simulationService.js'
import { startReplayFeed } from './market/replayFeed.js'
import { waitForSchema } from './db/schemaGate.js'
import { decrypt } from './utils/encryption.js'
import { startBacktestLoop, stopBacktestLoop } from './backtest/backtestLoop.js'
import { startStrategyEvidenceLoop, stopStrategyEvidenceLoop } from './backtest/strategyEvidenceLoop.js'
import { createAlertLoop } from './v2/alertLoop.js'
import { createAlertDispatcher } from '../../server/src/v2/alertDispatcher.js'
import webPush from 'web-push'
import { createIexStream, isEnabled as v2LiveFeedEnabled } from './v2/iexStream.js'
import { createSnapshotPoller } from './v2/snapshotPoller.js'
import { createBrokerSyncLoop, isEnabled as v2BrokerSyncEnabled } from './v2/brokerSyncLoop.js'
import { createExecutionLoop, isShadowEnabled as v2ExecutionShadowEnabled } from './v2/executionLoop.js'
import { allocate, loadDemand, slotSnapshot } from './v2/streamAllocator.js'
import { marketPaced } from './v2/marketHours.js'
import { alpacaSnapshotFetcher } from '../../server/src/v2/symbols.js'
import { sweepStaleDrafts, lastCompletedSession } from '../../server/src/v2/drafts.js'

const WORKER_ID    = `${os.hostname()}-${process.pid}`
const HEARTBEAT_MS = 5_000

let heartbeatTimer = null
let orderWorkerPromise = null
let streamClient = null
let v2Feed = null
let v2Alerts = null
let v2Dispatch = null
let v2Poller = null
let v2BrokerSync = null
let v2Execution = null
let v2AllocTimer = null
let v2DraftTimer = null
let v2DraftSweptFor = null
const healthState = {
  orderWorker: 'starting',
  alpacaRest: 'unknown',
  alpacaWs: 'unknown',
  calendar: 'unknown'
}

// ─── Bootstrap ───────────────────────────────────────────────────────────────


async function main() {
  log.info({ workerId: WORKER_ID, env: process.env.NODE_ENV ?? 'development' }, 'worker_start')
  startEngineReadMeter(prisma, { process: 'worker' })

  // Wire the inflight map from the bot engine into the order worker
  // so the worker can clear it when an order reaches a terminal state
  setInflightMap(inflightMap)

  if (process.env.WORKER_ORDER_PROCESSING !== 'disabled') {
    await waitForSchema()
    log.info('schema_ready')
  }

  // Controlled staging mode: WORKER_ORDER_PROCESSING=disabled verifies the database
  // and reports heartbeats only — no order worker, bot engine, or market stream, so
  // nothing can reach a broker. Unset keeps the normal runtime unchanged.
  // Simulator mode: only when explicitly configured on both switches AND a replay session
  // is named. Orders are filled by the internal replay simulator; no Alpaca client, stream
  // or credentials are ever created. Any partial configuration fails closed.
  const sim = simulationConfig()
  const simProcessing = process.env.WORKER_ORDER_PROCESSING === 'simulated'
  startV2LiveFeed({ legacyStream: !(simProcessing || sim.requested) && process.env.WORKER_ORDER_PROCESSING !== 'disabled' })
  startV2BrokerSync()
  startV2ExecutionShadow()
  if (simProcessing || sim.requested) {
    await prisma.$queryRaw`SELECT 1`
    log.info('db_connectivity_ok')
    if (!(simProcessing && sim.enabled)) {
      log.error({ WORKER_ORDER_PROCESSING: process.env.WORKER_ORDER_PROCESSING ?? null, BROKER_MODE: process.env.BROKER_MODE ?? null, session: sim.session },
        'simulator_misconfigured: requires WORKER_ORDER_PROCESSING=simulated, BROKER_MODE=simulated and SIM_REPLAY_SESSION=YYYY-MM-DD|latest; order processing not started')
      for (const k of ['orderWorker', 'alpacaWs', 'alpacaRest', 'calendar']) healthState[k] = 'disabled'
      startHeartbeat()
      return
    }
    if (sim.mode === 'historical_replay') {
      log.error('research_isolation_required: historical replay cannot start operational order processing')
      for (const key of ['orderWorker', 'alpacaWs', 'alpacaRest', 'calendar']) healthState[key] = 'disabled'
      startHeartbeat()
      startBacktestLoop()
      return
    }
    log.warn({ mode: sim.mode, session: sim.session ?? 'latest' },
      sim.mode === 'paper_daily'
        ? 'simulator_mode: paper trading on the latest daily close; no broker orders are submitted'
        : 'simulator_mode: historical replay fills only; no broker orders are submitted')
    orderWorkerPromise = startOrderWorker().catch((err) => {
      healthState.orderWorker = 'failed'
      log.error({ err }, 'order_worker_crashed')
      process.exit(1)
    })
    healthState.orderWorker = 'simulated'
    healthState.alpacaWs = 'disabled'
    healthState.alpacaRest = 'disabled'
    healthState.calendar = `${sim.mode}:${sim.session ?? 'latest'}`
    startHeartbeat()
    await startBotEngine()
    startBacktestLoop()
    startStrategyEvidenceLoop()
    startReplayFeed({
      session: sim.session,
      resolveSession: sim.mode === 'paper_daily' ? () => currentSimSession({ config: sim }) : null,
      onTick: (ticker) => onPriceTick(ticker),
    })
    return
  }

  if (process.env.WORKER_ORDER_PROCESSING === 'disabled') {
    await prisma.$queryRaw`SELECT 1`
    log.info('db_connectivity_ok')
    log.warn('worker_order_processing_disabled: connectivity-only mode (no order worker, bot engine, or market stream)')
    healthState.orderWorker = 'disabled'
    healthState.alpacaWs = 'disabled'
    healthState.alpacaRest = 'disabled'
    healthState.calendar = 'disabled'
    startHeartbeat()
    return
  }

  // Start the order worker loop — processes queued executions continuously.
  // Each execution carries userId → worker loads the correct BrokerAccount per order.
  orderWorkerPromise = startOrderWorker().catch((err) => {
    healthState.orderWorker = 'failed'
    log.error({ err }, 'order_worker_crashed')
    process.exit(1)
  })

  // Start the heartbeat
  startHeartbeat()
  startBacktestLoop()
  startStrategyEvidenceLoop()

  // Market data uses an explicit service-level credential for shared price streaming.
  // Never use an arbitrary customer account (brokerAccount.findFirst) for shared infrastructure.
  const marketCreds = getMarketDataCredentials()

  if (!marketCreds) {
    log.warn('no service-level market data credentials configured (ALPACA_MARKET_DATA_KEY/SECRET) — live stream disabled')
    healthState.alpacaWs = 'disabled'
    healthState.alpacaRest = 'disabled'
    // In dev / test, still start the bot engine and order worker for simulated ticks
    await startBotEngine()
    healthState.calendar = 'simulated'
    healthState.orderWorker = 'up'
    return
  }

  try {
    streamClient = new AlpacaClient({
      apiKey:    marketCreds.apiKey,
      apiSecret: marketCreds.apiSecret,
      paper:     marketCreds.paper
    })

    // Initialize market data stream — single WS connection for all tickers
    initDataStream(streamClient.raw)
    startQuoteSync()
    startUniverseSubscriptions()
    onQuote((ticker) => onPriceTick(ticker))
    healthState.alpacaWs = isConnected() ? 'up' : 'starting'

    // Initialize market calendar and schedule engine start/stop
    const { isOpen, msUntilOpen, msUntilClose } = await initCalendar(streamClient)
    healthState.alpacaRest = 'up'
    healthState.calendar = 'ready'
    healthState.orderWorker = 'up'

    if (isOpen) {
      log.info('market_open_at_boot')
      await startBotEngine()
      onMarketClose(msUntilClose, handleMarketClose)
    } else {
      log.info('market_closed_at_boot')
      onMarketOpen(msUntilOpen, handleMarketOpen)
    }
  } catch (err) {
    log.error({ err: err.message }, 'failed_to_initialize_market_data_stream')
    healthState.alpacaWs = 'failed'
    healthState.alpacaRest = 'failed'
    await startBotEngine()
  }
}

async function handleMarketOpen() {
  log.info('market_open')
  await refreshMarketState()
  ensureConnected()
  await startBotEngine()
  const { msUntilClose } = await refreshCalendar(streamClient)
  onMarketClose(msUntilClose, handleMarketClose)
}

async function handleMarketClose() {
  log.info('market_close')
  await refreshMarketState()
  stopBotEngine()
  disconnect()
  const { msUntilOpen } = await refreshCalendar(streamClient)
  onMarketOpen(msUntilOpen, handleMarketOpen)
}

// ─── Heartbeat ───────────────────────────────────────────────────────────────

// Server-side push alerts (Web Push + Discord / Telegram). Off unless ALERT_DISPATCH_ENABLED=true; push also
// needs the VAPID keys, and webhooks need ENCRYPTION_KEY to read their stored secrets.
function startAlertDispatch() {
  if (process.env.ALERT_DISPATCH_ENABLED !== 'true') { healthState.v2Dispatch = 'disabled'; return null }
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) log.warn('v2_alert_dispatch_no_vapid: webhooks only')
  const dispatcher = createAlertDispatcher({ prisma, log, webPush })
  dispatcher.start()
  healthState.v2Dispatch = 'running'
  return dispatcher
}

// v2 calendar live feed (IEX). Never shares priceCache with the legacy bot engine. The free plan allows
// one stream connection per account, so it stays off while the legacy live stream owns the connection.
function startV2LiveFeed({ legacyStream }) {
  if (!v2LiveFeedEnabled()) { healthState.v2LiveFeed = 'disabled'; return }
  if (legacyStream) {
    healthState.v2LiveFeed = 'blocked_by_legacy_stream'
    log.warn('v2_live_feed_skipped: the legacy Alpaca stream owns the single market-data connection')
    return
  }
  const credentials = getMarketDataCredentials()
  if (!credentials) { healthState.v2LiveFeed = 'missing_credentials'; log.error('v2_live_feed_missing_credentials'); return }
  v2Dispatch = startAlertDispatch()
  v2Alerts = createAlertLoop({ prisma, log, onFire: v2Dispatch ? v2Dispatch.enqueue : null })
  v2Alerts.start().catch((err) => log.error({ err: String(err?.message ?? err) }, 'v2_alert_loop_start_failed'))
  v2Feed = createIexStream({ prisma, credentials, log, onObservation: v2Alerts.onObservation })
  v2Feed.start()
  // L7: the 30 stream slots follow demand (core 10 pinned, then armed, open in Live, recent watchlist); overflow
  // is polled every 15 s and labelled DELAYED.
  v2Poller = createSnapshotPoller({ prisma, fetchSnapshot: alpacaSnapshotFetcher(), log, onObservation: v2Alerts.onObservation })
  v2Poller.start()
  const reallocate = async () => {
    try {
      const demand = await loadDemand(prisma)
      const { stream, poll } = allocate(demand)
      await v2Feed.setSymbols(stream)
      await v2Poller.setSymbols(poll)
      // Self-report for the feed health check (WorkerStatus.health.v2Slots, written every heartbeat).
      healthState.v2Slots = slotSnapshot(demand, { stream, poll })
    } catch (err) { log.error({ err: String(err?.message ?? err) }, 'v2_stream_allocation_failed') }
  }
  reallocate()
  v2AllocTimer = setInterval(marketPaced(reallocate, { idleEvery: 10 }), 30_000) // closed market: every 5 minutes
  healthState.v2LiveFeed = 'started'
  log.info('v2_live_feed_started')
}

// Slice 1 read-only broker sync. Off unless V2_BROKER_SYNC_ENABLED=true. Independent of order processing mode and
// of the live feed: it only issues REST GETs to each user's own broker, never opens a stream.
function startV2BrokerSync() {
  if (!v2BrokerSyncEnabled()) { healthState.v2BrokerSync = 'disabled'; return }
  // Controlled staging mode promises nothing reaches a broker; that includes reads.
  if (process.env.WORKER_ORDER_PROCESSING === 'disabled') { healthState.v2BrokerSync = 'blocked_by_disabled_mode'; return }
  if (!v2Dispatch) v2Dispatch = startAlertDispatch()
  v2BrokerSync = createBrokerSyncLoop({ prisma, log, onFire: v2Dispatch ? v2Dispatch.enqueue : null }).start()
  healthState.v2BrokerSync = 'started'
  log.info('v2_broker_sync_started')
}

// Slice 2A SHADOW execution: records would-have-sent brackets, never calls a broker. Only with
// V2_EXECUTION_ENABLED=true and V2_EXECUTION_MODE=shadow.
function startV2ExecutionShadow() {
  if (!v2ExecutionShadowEnabled()) { healthState.v2Execution = 'off'; return }
  if (process.env.WORKER_ORDER_PROCESSING === 'disabled') { healthState.v2Execution = 'blocked_by_disabled_mode'; return }
  v2Execution = createExecutionLoop({ prisma, log }).start()
  healthState.v2Execution = 'shadow'
  log.info('v2_execution_shadow_started')
}

function startHeartbeat() {
  const tick = async () => {
    try {
      const now = new Date()
      const queueLagMs = await getQueueLagMs()
      const connected = isConnected()
      // The v2 IEX stream and 15 s poller count as working market-data paths too (the legacy stream is off in v2).
      const v2Ws = v2Feed?.health()
      const v2WsOk = Boolean(v2Ws?.authenticated && v2Ws.lastMessageAt && now - Date.parse(v2Ws.lastMessageAt) < 60_000)
      const v2Rest = v2Poller?.health()
      const v2RestOk = Boolean(v2Rest?.lastPollAt && now - Date.parse(v2Rest.lastPollAt) < 60_000)
      const health = { marketData: { ...quoteSyncHealth(), stream: dataStreamHealth() }, ...healthState, v2Feed: v2Feed?.health() ?? null, v2Poller: v2Poller?.health() ?? null, v2Alerts: v2Alerts?.health() ?? null, v2Dispatcher: v2Dispatch?.stats() ?? null, v2BrokerSyncStats: v2BrokerSync?.health() ?? null, v2ExecutionStats: v2Execution?.health() ?? null, alpacaWs: connected ? 'up' : healthState.alpacaWs }
      await prisma.workerStatus.upsert({
        where:  { id: WORKER_ID },
        update: {
          lastSeen: now,
          queueLagMs,
          lastRestOkAt: healthState.alpacaRest === 'up' || v2RestOk ? now : undefined,
          lastWsOkAt: connected || v2WsOk ? now : undefined,
          lastCalendarRefreshAt: getLastCalendarRefreshAt() ?? undefined,
          health
        },
        create: {
          id: WORKER_ID,
          lastSeen: now,
          startedAt: now,
          queueLagMs,
          lastRestOkAt: healthState.alpacaRest === 'up' || v2RestOk ? now : undefined,
          lastWsOkAt: connected || v2WsOk ? now : undefined,
          lastCalendarRefreshAt: getLastCalendarRefreshAt() ?? undefined,
          health
        }
      })
    } catch (err) {
      log.warn({ err: err.message }, 'heartbeat_failed')
    }
  }
  heartbeatTimer = setInterval(tick, HEARTBEAT_MS)
  tick()
  // L9 nightly draft sweep: once per completed session, after its close (GET /day also catches a missed run).
  const sweepDrafts = async () => {
    const done = lastCompletedSession(new Date())
    if (done === v2DraftSweptFor) return
    try {
      const { archived } = await sweepStaleDrafts(prisma, { now: new Date() })
      v2DraftSweptFor = done
      log.info({ session: done, archived: archived.length }, 'v2_drafts_swept')
    } catch (err) { log.warn({ err: err.message }, 'v2_draft_sweep_failed') }
  }
  v2DraftTimer = setInterval(sweepDrafts, 15 * 60_000)
  sweepDrafts()
}

// ─── Graceful shutdown ────────────────────────────────────────────────────────

async function shutdown(signal) {
  log.info({ signal }, 'worker_shutdown')
  stopOrderWorker()
  stopBotEngine()
  disconnect()
  stopUniverseSubscriptions()
  await stopQuoteSync()
  if (heartbeatTimer) clearInterval(heartbeatTimer)
  stopBacktestLoop()
  stopStrategyEvidenceLoop()
  v2Alerts?.stop()
  v2BrokerSync?.stop()
  v2Execution?.stop()
  v2Dispatch?.stop()
  v2Poller?.stop()
  if (v2AllocTimer) clearInterval(v2AllocTimer)
  if (v2DraftTimer) clearInterval(v2DraftTimer)
  if (v2Feed) await Promise.race([v2Feed.stop(), sleep(2_000)])
  if (orderWorkerPromise) await Promise.race([orderWorkerPromise, sleep(2_000)])
  await prisma.$disconnect()
  process.exit(0)
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT',  () => shutdown('SIGINT'))
process.on('uncaughtException', (err) => {
  log.error({ err }, 'uncaught_exception')
  shutdown('uncaughtException')
})

main().catch(err => {
  log.fatal({ err }, 'startup_failed')
  process.exit(1)
})

async function refreshMarketState() {
  if (!streamClient) return
  try {
    await refreshCalendar(streamClient)
    healthState.alpacaRest = 'up'
    healthState.calendar = 'ready'
  } catch (err) {
    healthState.calendar = 'degraded'
    log.error({ err }, 'calendar_refresh_failed')
  }
}

async function getQueueLagMs() {
  const oldestQueued = await prisma.execution.findFirst({
    where: { status: 'queued' },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true }
  })
  return oldestQueued ? Date.now() - oldestQueued.createdAt.getTime() : 0
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}
