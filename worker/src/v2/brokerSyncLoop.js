// Read-only broker sync loop (CadenceDesk Slice 1). Off unless V2_BROKER_SYNC_ENABLED=true.
//
// Every few seconds it asks each connection the provider registry lets sync (server/src/v2/brokers/registry.js: the
// same eligibility as the API, including the per-user Schwab allowlist) whether it is due (server/src/v2/brokers/cadence.js:
// 15 s while hot, 60 s otherwise in market hours, one pre-open and one post-close sweep) and syncs the due ones one at
// a time. Isolated by design: it never touches worker/src/broker (clientCache), queues/orderWorker or
// simulationConfig, which hand back the internal simulator in simulated mode, and it opens no stream connection,
// so the v2 IEX feed keeps Alpaca's single market-data socket.
import { CADENCE, syncDue } from '../../../server/src/v2/brokers/cadence.js'
import { syncBrokerConnection } from '../../../server/src/v2/brokers/sync.js'
import { SYNC_CONNECTION_WHERE, SYNC_ELIGIBILITY_SELECT, syncEligibility } from '../../../server/src/v2/brokers/registry.js'
import { simulationSessionDateAt } from '../../../server/src/execution/simulation/calendar.js'
import { marketPaced } from './marketHours.js'

export const isEnabled = (env = process.env) => String(env.V2_BROKER_SYNC_ENABLED ?? '').toLowerCase() === 'true'
export const CREDENTIAL_BACKOFF_MS = 15 * 60_000
export const ERROR_BACKOFF_MS = 60_000

export function createBrokerSyncLoop({ prisma, log = console, now = () => new Date(), tickMs = 5_000, sync = syncBrokerConnection,
  onFire = null, env = process.env, setTimer = setInterval, clearTimer = clearInterval }) {
  const health = { connections: 0, synced: 0, imported: 0, errors: 0, lastTickAt: null, lastError: null }
  const backoffUntil = new Map() // connectionId -> ms; failed connections wait before the next attempt
  let timer = null
  let running = false

  /** Hot: a block watching / in trade today, or a broker position open on this connection. */
  async function isHot(c, session) {
    const [blocks, positions] = await Promise.all([
      prisma.calendarEvent.count({ where: { userId: c.userId, session, kind: 'trade', state: { in: ['watching', 'in_trade'] } } }),
      prisma.brokerPosition.count({ where: { brokerConnectionId: c.id } }),
    ])
    return blocks > 0 || positions > 0
  }

  /**
   * syncDue, asking isHot (two counts) only when the answer can change: in market hours, with the cool interval not
   * yet up. Overnight, pre-open, post-close and already-due rows cost no queries.
   */
  async function dueNow(c, at, session) {
    const cool = syncDue({ lastSyncedAt: c.lastSyncedAt, hot: false, now: at, session })
    if (cool.due || cool.reason !== 'market') return cool
    if (at.getTime() - new Date(c.lastSyncedAt).getTime() < CADENCE.hotMs) return cool
    return syncDue({ lastSyncedAt: c.lastSyncedAt, hot: await isHot(c, session), now: at, session })
  }

  async function tick() {
    if (running) return
    running = true
    const at = now()
    try {
      const rows = await prisma.brokerConnection.findMany({
        where: SYNC_CONNECTION_WHERE,
        select: { ...SYNC_ELIGIBILITY_SELECT, lastSyncedAt: true },
      })
      health.connections = rows.length
      const live = new Set(rows.map((c) => c.id))
      for (const id of backoffUntil.keys()) if (!live.has(id)) backoffUntil.delete(id) // disconnected: forget it
      const session = simulationSessionDateAt(at)
      for (const c of rows) {
        // Not enabled for its user (Schwab allowlist) or needs reconnecting: skipped, whichever `sync` is injected.
        if (!syncEligibility(c, { env, now: at }).ok) continue
        if ((backoffUntil.get(c.id) ?? 0) > at.getTime()) continue
        const { due, reason } = await dueNow(c, at, session)
        if (!due) continue
        const r = await sync(prisma, c.id, { now: at, log, onFire, env })
        if (r.skipped) continue
        if (r.ok) {
          health.synced += 1
          health.imported += r.imported ?? 0
          backoffUntil.delete(c.id)
        } else {
          health.errors += 1
          health.lastError = r.error ?? 'sync_failed'
          backoffUntil.set(c.id, at.getTime() + (r.credential ? CREDENTIAL_BACKOFF_MS : ERROR_BACKOFF_MS))
          log.warn?.({ connectionId: c.id, reason, error: r.error }, 'v2_broker_sync_error')
        }
      }
    } catch (err) {
      health.errors += 1
      health.lastError = 'loop_failed'
      log.error?.({ err: String(err?.message ?? err).slice(0, 200) }, 'v2_broker_sync_loop_failed')
    } finally {
      health.lastTickAt = at.toISOString()
      running = false
    }
  }

  return {
    // Closed market: syncDue is cool anyway; list connections once a minute instead of every 5 s.
    start() { if (!timer) { timer = setTimer(marketPaced(tick, { now, idleEvery: 12 }), tickMs); tick() } return this },
    stop() { if (timer) clearTimer(timer); timer = null },
    health: () => ({ ...health }),
    _tick: tick, // tests
  }
}
