// Read-only broker sync loop (CadenceDesk Slice 1). Off unless V2_BROKER_SYNC_ENABLED=true.
//
// Every few seconds it asks each active Alpaca key connection whether it is due (server/src/v2/brokers/cadence.js:
// 15 s while hot, 60 s otherwise in market hours, one pre-open and one post-close sweep) and syncs the due ones one at
// a time. Isolated by design: it never touches worker/src/broker (clientCache), queues/orderWorker or
// simulationConfig, which hand back the internal simulator in simulated mode, and it opens no stream connection,
// so the v2 IEX feed keeps Alpaca's single market-data socket.
import { syncDue } from '../../../server/src/v2/brokers/cadence.js'
import { syncBrokerConnection } from '../../../server/src/v2/brokers/sync.js'
import { isSchwabConfigured, SCHWAB_TERMINAL_REFRESH_ERRORS } from '../../../server/src/v2/brokers/schwabOAuth.js'
import { simulationSessionDateAt } from '../../../server/src/execution/simulation/calendar.js'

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

  async function tick() {
    if (running) return
    running = true
    const at = now()
    try {
      const rows = await prisma.brokerConnection.findMany({
        where: {
          status: 'active',
          syncStatus: { notIn: ['legacy', 'pending_account'] },
          OR: [
            { provider: 'alpaca', authMode: 'api_key' },
            { provider: 'schwab', authMode: 'oauth2' },
          ],
        },
        select: { id: true, userId: true, provider: true, authMode: true, lastSyncedAt: true, lastError: true, refreshExpiresAt: true },
      })
      health.connections = rows.length
      const session = simulationSessionDateAt(at)
      for (const c of rows) {
        if (c.provider === 'schwab') {
          if (SCHWAB_TERMINAL_REFRESH_ERRORS.includes(c.lastError)) continue
          if (c.refreshExpiresAt && new Date(c.refreshExpiresAt).getTime() <= at.getTime()) continue
          if (sync === syncBrokerConnection && !isSchwabConfigured(env)) continue
        }
        if ((backoffUntil.get(c.id) ?? 0) > at.getTime()) continue
        const { due, reason } = syncDue({ lastSyncedAt: c.lastSyncedAt, hot: await isHot(c, session), now: at, session })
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
    start() { if (!timer) { timer = setTimer(tick, tickMs); tick() } return this },
    stop() { if (timer) clearTimer(timer); timer = null },
    health: () => ({ ...health }),
    _tick: tick, // tests
  }
}
