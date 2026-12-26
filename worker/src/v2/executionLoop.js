// SHADOW execution loop (CadenceDesk Slice 2A). Runs only when V2_EXECUTION_ENABLED=true and
// V2_EXECUTION_MODE=shadow; any other combination (including 'paper' and 'live') leaves it off.
//
// Two jobs, both read-and-record only:
//   - Auto: a `trigger` AlertFire on a block armed for auto_buy becomes a SHADOW intent (gates → reservation →
//     BrokerOrder rows marked "Shadow · not sent").
//   - Release: SHADOW reservations whose window ended, block disarmed, or session closed are released.
// It never calls a broker, never opens a socket, and imports nothing from worker/src/broker, queues/orderWorker
// or simulationConfig.
import { executionMode } from '../../../server/src/v2/execution/ExecutionAdapter.js'
import { runShadowIntent, releaseShadowReservations } from '../../../server/src/v2/execution/shadow.js'
import { marketPaced } from './marketHours.js'

export const TICK_MS = 2_000
export const RELEASE_EVERY_MS = 15_000
export const isShadowEnabled = (env = process.env) => executionMode(env).mode === 'shadow'

export function createExecutionLoop({ prisma, log = console, env = process.env, now = () => new Date(), tickMs = TICK_MS,
  run = runShadowIntent, release = releaseShadowReservations, setTimer = setInterval, clearTimer = clearInterval }) {
  const health = { intents: 0, logged: 0, refused: 0, released: 0, lastTickAt: null, lastError: null, lastRefusal: null }
  let cursor = null // firedAt of the newest trigger handled; starts at boot so old triggers never replay
  let lastRelease = 0
  let timer = null
  let running = false

  async function tick() {
    if (running) return
    running = true
    const at = now()
    try {
      if (!cursor) cursor = at
      const fires = await prisma.alertFire.findMany({ where: { kind: 'trigger', firedAt: { gt: cursor } }, orderBy: { firedAt: 'asc' }, take: 50 })
      for (const f of fires) {
        cursor = f.firedAt
        const ev = await prisma.calendarEvent.findUnique({ where: { id: f.eventId }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } })
        const v = ev?.versions?.[0]
        if (!ev || ev.kind !== 'trade' || v?.mode !== 'auto_buy' || v.id !== f.versionId) continue
        health.intents += 1
        const r = await run(prisma, { userId: ev.userId, eventId: ev.id, intent: 'auto', now: at, env, log })
        if (r.ok && !r.duplicate) health.logged += 1
        if (!r.ok) { health.refused += 1; health.lastRefusal = r.reason }
      }
      if (at.getTime() - lastRelease >= RELEASE_EVERY_MS) {
        lastRelease = at.getTime()
        health.released += await release(prisma, { now: at, log })
      }
    } catch (err) {
      health.lastError = String(err?.message ?? err).slice(0, 200)
      log.error?.({ err: health.lastError }, 'v2_execution_loop_failed')
    } finally {
      health.lastTickAt = at.toISOString()
      running = false
    }
  }

  return {
    // Triggers only fire in market hours: closed, look once a minute instead of every 2 s.
    start() { if (!timer) { timer = setTimer(marketPaced(tick, { now, idleEvery: 30 }), tickMs); tick() } return this },
    stop() { if (timer) clearTimer(timer); timer = null },
    health: () => ({ ...health }),
    _tick: tick,
  }
}
