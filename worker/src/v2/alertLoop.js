// Runs the price-cross checker (server/src/v2/alerts.js) over live IEX observations for every Watching block.
// Writes AlertFire rows. Alert-only in Slice A: no orders. Restart-safe: phase is rebuilt from AlertFire history.
import { step, stateFromHistory } from '../../../server/src/v2/alerts.js'
import { MOVING_LEVEL_SETUPS } from '../../../server/src/v2/events.js'
import { simulationSession } from '../../../server/src/execution/simulation/calendar.js'
import { fillOrbBlocks } from '../../../server/src/v2/orbLevels.js'

const CLOSE_OUT_BEFORE_MS = 5 * 60_000
function closeOutFor(session) {
  const cal = simulationSession(session)
  return cal?.closeAt ? new Date(new Date(cal.closeAt).getTime() - CLOSE_OUT_BEFORE_MS) : null
}

const LIVE_MAX_AGE_MS = 5_000
const STALE_AFTER_MS = 60_000
const n = (v) => (v == null ? null : Number(v))

export function createAlertLoop({ prisma, log = console, now = () => new Date(), reloadMs = 5_000, tickMs = 15_000,
  setTimer = setInterval, clearTimer = clearInterval }) {
  const blocks = new Map()   // versionId -> block
  const states = new Map()   // versionId -> checker state
  const lastObsAt = new Map() // symbol -> ms of the last live observation
  const closeOutSent = new Set() // versionIds reminded to sell at close-out
  const health = { watching: 0, fired: 0, errors: 0, lastReloadAt: null }
  const timers = []
  let queue = Promise.resolve()

  const enqueue = (fn) => { queue = queue.then(fn).catch((err) => { health.errors += 1; log.error({ err: String(err?.message ?? err) }, 'v2_alert_loop_failed') }); return queue }

  async function reload() {
    const filled = await fillOrbBlocks(prisma, { now: now(), openAtFor: (s) => simulationSession(s)?.openAt ?? null })
    if (filled.length) log.info({ filled }, 'v2_orb_levels_filled')
    const events = await prisma.calendarEvent.findMany({
      where: { state: { in: ['watching', 'in_trade'] }, kind: 'trade' },
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
    })
    const predictionIds = events.map((e) => e.predictionId).filter(Boolean)
    const setups = predictionIds.length
      ? new Map((await prisma.setupPrediction.findMany({ where: { id: { in: predictionIds } }, select: { id: true, setupId: true } })).map((p) => [p.id, p.setupId]))
      : new Map()
    const next = new Map()
    for (const e of events) {
      const v = e.versions[0]
      if (!v || v.entryPrice == null) continue
      if (MOVING_LEVEL_SETUPS.has(setups.get(e.predictionId))) continue // a fixed price would be stale
      next.set(v.id, { id: e.id, versionId: v.id, symbol: e.symbol, held: e.state === 'in_trade', session: e.session,
        entry: n(v.entryPrice), stop: n(v.stopPrice), goal: n(v.goalPrice), holdThroughClose: v.holdThroughClose,
        triggerMode: v.triggerMode, windowStartAt: v.windowStartAt, windowEndAt: v.windowEndAt, startBufferAt: v.startBufferAt })
    }
    // A block the user reports holding is triggered by definition, even if our checker never saw the cross.
    const fresh = [...next.keys()].filter((id) => !states.has(id) || (next.get(id).held && states.get(id).phase === 'armed'))
    if (fresh.length) {
      const fired = await prisma.alertFire.findMany({ where: { versionId: { in: fresh }, feed: { not: 'user' } }, select: { versionId: true, kind: true } })
      for (const id of fresh) {
        const kinds = fired.filter((f) => f.versionId === id).map((f) => f.kind)
        states.set(id, stateFromHistory(next.get(id).held ? [...kinds, 'trigger'] : kinds))
        if (kinds.includes('close_out')) closeOutSent.add(id)
      }
    }
    for (const id of states.keys()) if (!next.has(id)) { states.delete(id); closeOutSent.delete(id) }
    blocks.clear()
    for (const [id, b] of next) blocks.set(id, b)
    health.watching = blocks.size
    health.lastReloadAt = now().toISOString()
  }

  async function apply(block, obs) {
    const { state, events } = step(block, states.get(block.versionId), obs)
    states.set(block.versionId, state)
    for (const ev of events) {
      await prisma.alertFire.create({ data: { eventId: block.id, versionId: block.versionId, kind: ev.kind, price: ev.price,
        quoteAgeMs: obs.at ? Math.max(0, now().getTime() - new Date(obs.at).getTime()) : null, feed: 'iex', firedAt: ev.at } })
      health.fired += 1
      log.info({ symbol: block.symbol, kind: ev.kind, price: ev.price }, 'v2_alert')
    }
    // A finished checker (goal / stop / window closed) means the block is done for alert purposes.
    if (state.phase === 'done' && events.length) {
      await prisma.calendarEvent.updateMany({ where: { id: block.id, state: 'watching' }, data: { state: 'done' } })
    }
  }

  /** Called by the IEX stream for every trade and finished bar. */
  function onObservation(obs) {
    const ageMs = now().getTime() - new Date(obs.at).getTime()
    // A polled (DELAYED) price is never live: it can't fire a trigger on its own (L7).
    const live = !obs.delayed && ageMs <= LIVE_MAX_AGE_MS + (obs.kind === 'bar' ? 60_000 : 0)
    if (live) lastObsAt.set(obs.symbol, now().getTime())
    const mine = [...blocks.values()].filter((b) => b.symbol === obs.symbol)
    if (!mine.length) return
    enqueue(async () => { for (const b of mine) await apply(b, { ...obs, live }) })
  }

  /** Timer: closes windows and reports stale prices even when no trades arrive. */
  function tick() {
    const at = now()
    enqueue(async () => {
      for (const b of blocks.values()) {
        await apply(b, { kind: 'tick', at, live: true })
        // Still holding at close-out (2:55 PM CT on a normal day): remind once, alerts-only.
        const closeOutAt = closeOutFor(b.session)
        if (b.held && !b.holdThroughClose && closeOutAt && at >= closeOutAt && !closeOutSent.has(b.versionId)) {
          closeOutSent.add(b.versionId)
          await prisma.alertFire.create({ data: { eventId: b.id, versionId: b.versionId, kind: 'close_out', feed: 'clock', firedAt: at } })
          health.fired += 1
        }
        const last = lastObsAt.get(b.symbol)
        const stale = last == null || at.getTime() - last > STALE_AFTER_MS
        if (stale) await apply(b, { kind: 'trade', price: null, at, live: false })
      }
    })
  }

  return {
    onObservation,
    async start() {
      await enqueue(reload)
      timers.push(setTimer(() => enqueue(reload), reloadMs), setTimer(tick, tickMs))
    },
    stop() { for (const t of timers) clearTimer(t) },
    health: () => ({ ...health }),
    _reload: () => enqueue(reload), _tick: tick, _drain: () => queue, // tests
  }
}
