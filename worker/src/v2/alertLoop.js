// Runs the price-cross checker (server/src/v2/alerts.js) over live IEX observations for every Watching block.
// Writes AlertFire rows. Alert-only in Slice A: no orders. Restart-safe: phase is rebuilt from AlertFire history.
import { step, stateFromHistory } from '../../../server/src/v2/alerts.js'
import { MOVING_LEVEL_SETUPS } from '../../../server/src/v2/events.js'
import { simulationSession } from '../../../server/src/execution/simulation/calendar.js'
import { fillOrbBlocks } from '../../../server/src/v2/orbLevels.js'
import { userMayUseSharedIex } from '../../../server/src/v2/sharedIex.js'
import { marketPaced } from './marketHours.js'
import { onPracticeEvent, closeAtSellBy, practiceEnabled } from '../../../server/src/v2/practice.js'
import { crossed } from '../../../server/src/v2/personalItems.js'

const CLOSE_OUT_DEFAULT_MIN = 5
const CLOSE_OUT_WARNING_MS = 10 * 60_000
/** The user's close-out: their L5 minutes before the bell (half days close 1 PM ET, so this moves with them). */
export function closeOutFor(session, minutes = CLOSE_OUT_DEFAULT_MIN) {
  const cal = simulationSession(session)
  return cal?.closeAt ? new Date(new Date(cal.closeAt).getTime() - minutes * 60_000) : null
}

const LIVE_MAX_AGE_MS = 5_000
const STALE_AFTER_MS = 60_000
const n = (v) => (v == null ? null : Number(v))

export function createAlertLoop({ prisma, log = console, now = () => new Date(), reloadMs = 5_000, tickMs = 15_000,
  setTimer = setInterval, clearTimer = clearInterval, onFire = null }) {
  const practiceOn = practiceEnabled()
  // Hands each new AlertFire row to the push / webhook dispatcher. Fire-and-forget: never awaited, never throws.
  const notify = (row) => { try { onFire?.(row) } catch (err) { log.error({ err: String(err?.message ?? err) }, 'v2_alert_notify_failed') } }
  const blocks = new Map()   // versionId -> block
  const states = new Map()   // versionId -> checker state
  const lastObsAt = new Map() // symbol -> ms of the last live observation
  const lastLive = new Map()  // symbol -> { price, at } of the last live trade (practice sell-by exits)
  const closeOutSent = new Set() // versionIds reminded to sell at close-out
  const closeOutWarned = new Set() // versionIds warned 10 minutes before close-out (L9)
  const personal = new Map() // eventId -> reminder or price alert still waiting (personalItems.js)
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
    const items = await prisma.calendarEvent.findMany({ where: { state: 'watching', kind: { in: ['reminder', 'alert'] } }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } })
    const userIds = [...new Set([...events, ...items].map((e) => e.userId).filter(Boolean))]
    const profiles = userIds.length && prisma.riskProfile?.findMany
      ? new Map((await prisma.riskProfile.findMany({ where: { userId: { in: userIds } }, select: { userId: true, closeOutMinutesBeforeClose: true } })).map((p) => [p.userId, p.closeOutMinutesBeforeClose]))
      : new Map()
    const iexAccess = userIds.length && prisma.user?.findMany
      ? new Map((await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, email: true, role: true, sharedIexFeed: true } })).map((u) => [u.id, userMayUseSharedIex(u)]))
      : null
    // Practice blocks (mode 'practice'): the simulator's open trade makes them "held" for stop / goal / sell-by.
    const practiceIds = events.filter((e) => e.versions[0]?.mode === 'practice').map((e) => e.versions[0].id)
    const practiceOpen = practiceIds.length && prisma.practiceTrade?.findMany
      ? new Set((await prisma.practiceTrade.findMany({ where: { versionId: { in: practiceIds }, status: 'open' }, select: { versionId: true } })).map((r) => r.versionId))
      : new Set()
    const next = new Map()
    for (const e of events) {
      const v = e.versions[0]
      if (!v || v.entryPrice == null) continue
      if (MOVING_LEVEL_SETUPS.has(setups.get(e.predictionId))) continue // a fixed price would be stale
      const practice = v.mode === 'practice'
      if (practice && !practiceOn) continue // simulator switched off: a practice plan is neither simulated nor alerted
      next.set(v.id, { id: e.id, versionId: v.id, symbol: e.symbol, userId: e.userId, practice, held: e.state === 'in_trade' || practiceOpen.has(v.id), session: e.session,
        version: practice ? { sizedQty: v.sizedQty, sizingInputs: v.sizingInputs, stopPrice: v.stopPrice } : null,
        entry: n(v.entryPrice), stop: n(v.stopPrice), goal: n(v.goalPrice), holdThroughClose: v.holdThroughClose,
        triggerMode: v.triggerMode, windowStartAt: v.windowStartAt, windowEndAt: v.windowEndAt, startBufferAt: v.startBufferAt,
        closeOutMin: profiles.get(e.userId) ?? CLOSE_OUT_DEFAULT_MIN, iex: !iexAccess || iexAccess.get(e.userId) !== false })
    }
    // A block the user reports holding is triggered by definition, even if our checker never saw the cross.
    const fresh = [...next.keys()].filter((id) => !states.has(id) || (next.get(id).held && states.get(id).phase === 'armed'))
    if (fresh.length) {
      const fired = await prisma.alertFire.findMany({ where: { versionId: { in: fresh }, feed: { not: 'user' } }, select: { versionId: true, kind: true } })
      for (const id of fresh) {
        const kinds = fired.filter((f) => f.versionId === id).map((f) => f.kind)
        states.set(id, stateFromHistory(next.get(id).held ? [...kinds, 'trigger'] : kinds))
        if (kinds.includes('close_out')) closeOutSent.add(id)
        if (kinds.includes('close_out_warning')) closeOutWarned.add(id)
      }
    }
    for (const id of states.keys()) if (!next.has(id)) { states.delete(id); closeOutSent.delete(id); closeOutWarned.delete(id) }
    blocks.clear()
    for (const [id, b] of next) blocks.set(id, b)
    // Reminders and price alerts: no plan, no checker state; each fires once and is then done.
    personal.clear()
    for (const e of items) {
      const v = e.versions?.[0]
      if (!v?.windowStartAt) continue
      personal.set(e.id, { id: e.id, versionId: v.id, kind: e.kind, symbol: e.symbol, level: n(v.entryPrice), direction: v.side,
        startAt: new Date(v.windowStartAt), endAt: v.windowEndAt ? new Date(v.windowEndAt) : null, iex: !iexAccess || iexAccess.get(e.userId) !== false })
    }
    health.watching = blocks.size
    health.lastReloadAt = now().toISOString()
  }

  async function apply(block, obs) {
    const { state, events } = step(block, states.get(block.versionId), obs)
    states.set(block.versionId, state)
    for (const ev of events) {
      // Practice blocks are run by the simulator, silently: their checker events are recorded with feed 'practice'
      // (never pushed, never listed as alerts, never counted as real discipline) and handed to practice.js.
      const row = await prisma.alertFire.create({ data: { eventId: block.id, versionId: block.versionId, kind: ev.kind, price: ev.price,
        quoteAgeMs: obs.at ? Math.max(0, now().getTime() - new Date(obs.at).getTime()) : null, feed: block.practice ? 'practice' : 'iex', firedAt: ev.at } })
      health.fired += 1
      if (block.practice) {
        const sim = await onPracticeEvent(prisma, block, ev)
        if (ev.kind === 'trigger' && sim?.status === 'open') block.held = true
        log.info({ symbol: block.symbol, kind: ev.kind, price: ev.price, practice: sim?.status ?? null }, 'v2_practice')
      } else {
        notify(row)
        log.info({ symbol: block.symbol, kind: ev.kind, price: ev.price }, 'v2_alert')
      }
    }
    // A finished checker (goal / stop / window closed) means the block is done for alert purposes.
    if (state.phase === 'done' && events.length) {
      await prisma.calendarEvent.updateMany({ where: { id: block.id, state: 'watching' }, data: { state: 'done' } })
    }
  }

  /** Fires one reminder / price alert (or quietly ends an alert that never happened) and marks it done. */
  async function finishItem(it, kind, { at, price = null, feed }) {
    if (!personal.has(it.id)) return
    personal.delete(it.id)
    const moved = await prisma.calendarEvent.updateMany({ where: { id: it.id, state: 'watching' }, data: { state: 'done' } })
    if (moved?.count === 0) return // cancelled or already done by another process
    const row = await prisma.alertFire.create({ data: { eventId: it.id, versionId: it.versionId, kind, price, feed, firedAt: at } })
    health.fired += 1
    if (kind !== 'alert_expired') notify(row)
    log.info({ symbol: it.symbol, kind }, 'v2_personal_item')
  }

  async function priceAlert(it, obs) {
    const at = new Date(obs.at)
    if (at < it.startAt || (it.endAt && at > it.endAt)) return
    if (crossed(it.direction, it.level, Number(obs.price))) await finishItem(it, 'price_alert', { at, price: obs.price, feed: 'iex' })
  }

  /** Called by the IEX stream for every trade and finished bar. */
  function onObservation(obs) {
    const ageMs = now().getTime() - new Date(obs.at).getTime()
    // A polled (DELAYED) price is never live: it can't fire a trigger on its own (L7).
    const live = !obs.delayed && ageMs <= LIVE_MAX_AGE_MS + (obs.kind === 'bar' ? 60_000 : 0)
    if (live) lastObsAt.set(obs.symbol, now().getTime())
    if (live && obs.kind === 'trade' && obs.price != null) lastLive.set(obs.symbol, { price: Number(obs.price), at: obs.at })
    const alerts = live && obs.kind === 'trade' ? [...personal.values()].filter((it) => it.kind === 'alert' && it.iex && it.symbol === obs.symbol) : []
    if (alerts.length) enqueue(async () => { for (const it of alerts) await priceAlert(it, obs) })
    const mine = [...blocks.values()].filter((b) => b.iex && b.symbol === obs.symbol)
    if (!mine.length) return
    enqueue(async () => { for (const b of mine) await apply(b, { ...obs, live }) })
  }

  /** Timer: closes windows and reports stale prices even when no trades arrive. */
  function tick() {
    const at = now()
    enqueue(async () => {
      for (const it of [...personal.values()]) {
        if (it.kind === 'reminder' && at >= it.startAt) await finishItem(it, 'reminder', { at, feed: 'clock' })
        else if (it.kind === 'alert' && it.endAt && at >= it.endAt) await finishItem(it, 'alert_expired', { at, feed: 'clock' })
      }
      for (const b of blocks.values()) {
        if (b.iex) await apply(b, { kind: 'tick', at, live: true })
        // Still holding at close-out (2:55 PM CT on a normal day): remind once, alerts-only.
        const closeOutAt = closeOutFor(b.session, b.closeOutMin)
        // Ten minutes before close-out: one quiet warning (L9). Skipped when close-out has already passed.
        if (!b.practice && b.held && !b.holdThroughClose && closeOutAt && at < closeOutAt && closeOutAt.getTime() - at.getTime() <= CLOSE_OUT_WARNING_MS && !closeOutWarned.has(b.versionId)) {
          closeOutWarned.add(b.versionId)
          notify(await prisma.alertFire.create({ data: { eventId: b.id, versionId: b.versionId, kind: 'close_out_warning', feed: 'clock', firedAt: at } }))
          health.fired += 1
        }
        if (b.held && !b.holdThroughClose && closeOutAt && at >= closeOutAt && !closeOutSent.has(b.versionId)) {
          closeOutSent.add(b.versionId)
          const row = await prisma.alertFire.create({ data: { eventId: b.id, versionId: b.versionId, kind: 'close_out', feed: b.practice ? 'practice' : 'clock', firedAt: at } })
          health.fired += 1
          if (b.practice) {
            // Sell-by: the simulator sells at the last live price it saw and stops checking this block.
            const last = lastLive.get(b.symbol) ?? null
            await closeAtSellBy(prisma, b, { lastPrice: last?.price ?? null, lastAt: last?.at ?? null, at })
            states.set(b.versionId, { ...(states.get(b.versionId) ?? {}), phase: 'done' })
          } else {
            notify(row)
          }
        }
        const last = lastObsAt.get(b.symbol)
        const stale = last == null || at.getTime() - last > STALE_AFTER_MS
        if (b.iex && stale) await apply(b, { kind: 'trade', price: null, at, live: false })
      }
    })
  }

  return {
    onObservation,
    async start() {
      await enqueue(reload)
      // Closed market: reload once a minute and tick once a minute instead of every 5 s / 15 s.
      timers.push(setTimer(marketPaced(() => enqueue(reload), { now, idleEvery: 12 }), reloadMs), setTimer(marketPaced(tick, { now, idleEvery: 4 }), tickMs))
    },
    stop() { for (const t of timers) clearTimer(t) },
    health: () => ({ ...health }),
    _reload: () => enqueue(reload), _tick: tick, _drain: () => queue, // tests
  }
}
