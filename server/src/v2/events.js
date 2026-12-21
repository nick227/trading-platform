// Calendar block writes (Slice A). Every content change is a new immutable CalendarEventVersion;
// state changes (watching, paused, skipped) are logged as AlertFire rows (kind armed/paused/skipped, feed 'user').
import { sizeLong, canEnter, RISK_DEFAULTS } from './risk.js'
import { resolveOrb } from './orbLevels.js'
import { simulationSession } from '../execution/simulation/calendar.js'

export class EventError extends Error {
  constructor(message, code, statusCode = 400, reasons = null) { super(message); this.code = code; this.statusCode = statusCode; this.reasons = reasons }
}

const LEVEL_KEYS = ['entryPrice', 'stopPrice', 'goalPrice']
const EDITABLE = [...LEVEL_KEYS, 'triggerMode', 'startBufferAt', 'holdThroughClose']
const SKIP_REASONS = new Set(['news', 'chop', 'late', 'other'])
const ACTIVE = ['watching', 'in_trade']
// Setups whose trigger level moves during the day. The alert checker compares against a fixed price, so
// watching them would fire at a stale level; refused until a moving trigger exists (needs the full-market VWAP).
export const MOVING_LEVEL_SETUPS = new Set(['vwap_reclaim'])
const n = (v) => (v == null || v === '' ? null : Number(v))
const ctClock = (d) => new Date(d).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' })
const LIMIT_TEXT = {
  max_concurrent: () => 'Already watching the maximum number of trades',
  cooldown: (r) => `Step back after a loss — new watching opens at ${ctClock(r.until)} CT`,
  daily_loss: () => 'Done for today — you reached your daily loss limit',
  consecutive_losses: () => 'Done for today — two losses in a row',
  max_trades: () => 'Done for today — that was your last trade',
}

async function riskContext(prisma, userId, session) {
  const [profile, day] = await Promise.all([
    prisma.riskProfile.findUnique({ where: { userId } }),
    prisma.riskDayState.findUnique({ where: { userId_session: { userId, session } } }),
  ])
  return { profile, day, riskCents: (profile ?? RISK_DEFAULTS).riskPerTradeCents }
}

function sizeFor(levels, riskCents) {
  if (levels.entryPrice == null || levels.stopPrice == null) return { qty: null, sizing: null }
  const r = sizeLong({ entry: levels.entryPrice, stop: levels.stopPrice, goal: levels.goalPrice, riskCents })
  return { qty: r.ok ? r.qty : null, sizing: r }
}

async function loadOwned(prisma, userId, eventId) {
  const e = await prisma.calendarEvent.findUnique({ where: { id: eventId }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } })
  if (!e || e.userId !== userId) throw new EventError('Block not found', 'NOT_FOUND', 404)
  return { event: e, current: e.versions[0] ?? null }
}

async function logState(prisma, event, versionId, kind) {
  await prisma.alertFire.create({ data: { eventId: event.id, versionId, kind, feed: 'user' } })
}

/** "+ Plan this trade" (or "Skip this idea") from a published idea. One block per idea per user. */
export async function planFromIdea(prisma, { userId, predictionId, skip = null, now = new Date() }) {
  const p = await prisma.setupPrediction.findUnique({ where: { id: predictionId } })
  if (!p) throw new EventError('Idea not found', 'NOT_FOUND', 404)
  if (now >= new Date(p.windowEndAt)) throw new EventError('This idea’s window has already closed', 'WINDOW_CLOSED', 409)
  const existing = await prisma.calendarEvent.findFirst({ where: { userId, predictionId } })
  if (existing) {
    if (skip) return setState(prisma, { userId, eventId: existing.id, state: 'skipped', reason: skip })
    return loadOwned(prisma, userId, existing.id)
  }
  if (skip && !SKIP_REASONS.has(skip)) throw new EventError('Pick a reason: news, chop, late or other', 'BAD_REASON')
  let rules = p.rules ?? {}
  if (p.setupId === 'orb' && rules.entry == null && now >= new Date(p.windowStartAt)) {
    const openAt = simulationSession(p.session)?.openAt
    const lv = openAt ? await resolveOrb(prisma, { symbol: p.symbol, session: p.session, openAt }) : {}
    if (lv.entry != null && lv.goal != null) rules = lv
  }
  const levels = { entryPrice: n(rules.entry), stopPrice: n(rules.stop), goalPrice: n(rules.goal) }
  const { riskCents } = await riskContext(prisma, userId, p.session)
  const { qty, sizing } = sizeFor(levels, riskCents)
  const event = await prisma.calendarEvent.create({
    data: {
      userId, session: p.session, symbol: p.symbol, kind: 'trade', predictionId: p.id,
      state: skip ? 'skipped' : 'planned', skipReason: skip,
      versions: { create: [{ version: 1, author: 'user', ...levels, windowStartAt: p.windowStartAt, windowEndAt: p.windowEndAt,
        sizedQty: qty, sizingInputs: sizing ? { riskCents, reasons: sizing.reasons } : undefined }] },
    },
    include: { versions: true },
  })
  const v = event.versions[0]
  await prisma.calendarEvent.update({ where: { id: event.id }, data: { currentVersionId: v.id } })
  if (skip) await logState(prisma, event, v.id, 'skipped')
  return { event: { ...event, currentVersionId: v.id }, current: v }
}

/** Edit levels/trigger/timing: a new version. A Watching block must be paused first. */
export async function editBlock(prisma, { userId, eventId, changes, author = 'user', note = null }) {
  const { event, current } = await loadOwned(prisma, userId, eventId)
  if (ACTIVE.includes(event.state)) throw new EventError('Pause watching before changing this block', 'ACTIVE_BLOCK', 409)
  if (['done', 'cancelled'].includes(event.state)) throw new EventError('This block is finished', 'FINISHED', 409)
  const data = {}
  for (const k of EDITABLE) if (k in (changes ?? {})) data[k] = changes[k]
  for (const k of LEVEL_KEYS) if (k in data) data[k] = n(data[k])
  if ('triggerMode' in data && !['cross', 'bar_close'].includes(data.triggerMode)) throw new EventError('Unknown trigger', 'BAD_TRIGGER')
  if ('startBufferAt' in data) data.startBufferAt = data.startBufferAt ? new Date(data.startBufferAt) : null
  if ('holdThroughClose' in data) data.holdThroughClose = Boolean(data.holdThroughClose)
  if (changes && 'windowEndAt' in changes && changes.windowEndAt != null) {
    const end = new Date(changes.windowEndAt)
    const closeOut = simulationSession(event.session) ? Date.parse(simulationSession(event.session).closeAt) - 5 * 60_000 : null
    if (!(end > new Date(current.windowStartAt))) throw new EventError('The window must end after it starts', 'BAD_WINDOW')
    if (closeOut != null && end.getTime() > closeOut) throw new EventError('The window can’t run past the close-out', 'BAD_WINDOW')
    data.windowEndAt = end
  }
  const levels = { entryPrice: n(current?.entryPrice), stopPrice: n(current?.stopPrice), goalPrice: n(current?.goalPrice), ...pick(data, LEVEL_KEYS) }
  const { riskCents } = await riskContext(prisma, userId, event.session)
  const { qty, sizing } = sizeFor(levels, riskCents)
  if (sizing && !sizing.ok) throw new EventError('These levels don’t size within your risk per trade', 'BAD_LEVELS', 400, sizing.reasons)
  const next = await prisma.calendarEventVersion.create({
    data: {
      eventId, version: (current?.version ?? 0) + 1, author,
      mode: current?.mode ?? 'watching', side: 'long', triggerMode: current?.triggerMode ?? 'cross',
      entryRule: current?.entryRule ?? undefined, windowStartAt: current.windowStartAt, windowEndAt: current.windowEndAt,
      startBufferAt: current?.startBufferAt ?? null, holdThroughClose: current?.holdThroughClose ?? false,
      ...data, ...levels, sizedQty: qty, sizingInputs: sizing ? { riskCents, reasons: sizing.reasons, ...(note ? { note } : {}) } : undefined,
    },
  })
  await prisma.calendarEvent.update({ where: { id: eventId }, data: { currentVersionId: next.id } })
  if (event.predictionId) {
    const diff = {}
    for (const k of LEVEL_KEYS) if (n(current?.[k]) !== levels[k]) diff[k] = { before: n(current?.[k]), after: levels[k] }
    if (Object.keys(diff).length) {
      await prisma.predictionAdjustment.create({ data: { predictionId: event.predictionId, eventVersionId: next.id, author, diff } })
    }
  }
  return { event: { ...event, currentVersionId: next.id }, current: next }
}

function pick(o, keys) { const out = {}; for (const k of keys) if (k in o) out[k] = o[k]; return out }

/** Start watching / pause / skip. Arming is allowed without live prices: the checker only fires on LIVE. */
export async function setState(prisma, { userId, eventId, state, reason = null, now = new Date() }) {
  const { event, current } = await loadOwned(prisma, userId, eventId)
  if (!current) throw new EventError('Block has no content yet', 'NO_VERSION', 409)
  const from = event.state
  if (state === 'watching') {
    if (!['planned'].includes(from)) throw new EventError('Only a planned block can start watching', 'BAD_TRANSITION', 409)
    if (now >= new Date(current.windowEndAt)) throw new EventError('This window has already closed', 'WINDOW_CLOSED', 409)
    const setupId = event.predictionId ? (await prisma.setupPrediction.findUnique({ where: { id: event.predictionId } }))?.setupId : null
    // A Morning Breakout can be armed before 8:35: its levels are filled in when the first 5 minutes close.
    const awaitingOrb = setupId === 'orb' && current.entryPrice == null && now < new Date(current.windowStartAt)
    if (current.sizedQty == null && !awaitingOrb) throw new EventError('Set Buy if it hits and Get out prices first', 'NO_LEVELS', 409)
    if (MOVING_LEVEL_SETUPS.has(setupId)) {
      throw new EventError('Today’s average price moves all day, so watching for it isn’t available yet — keep this plan and check it by hand', 'MOVING_LEVEL', 409)
    }
    const { profile, day } = await riskContext(prisma, userId, event.session)
    const activeCount = await prisma.calendarEvent.count({ where: { userId, session: event.session, state: { in: ACTIVE } } })
    const ok = canEnter({ day, profile, activeCount, now })
    if (!ok.ok) throw new EventError(LIMIT_TEXT[ok.reason]?.(ok) ?? 'Done for today — no new trades', ok.reason.toUpperCase(), 409)
  } else if (state === 'planned') {
    if (from !== 'watching') throw new EventError('Only a watching block can be paused', 'BAD_TRANSITION', 409)
  } else if (state === 'skipped') {
    if (!['planned', 'watching'].includes(from)) throw new EventError('This block can’t be skipped now', 'BAD_TRANSITION', 409)
    if (!SKIP_REASONS.has(reason)) throw new EventError('Pick a reason: news, chop, late or other', 'BAD_REASON')
  } else {
    throw new EventError('Unknown state', 'BAD_STATE')
  }
  const updated = await prisma.calendarEvent.update({ where: { id: eventId }, data: { state, skipReason: state === 'skipped' ? reason : event.skipReason } })
  await logState(prisma, event, current.id, state === 'watching' ? 'armed' : state === 'planned' ? 'paused' : 'skipped')
  return { event: updated, current }
}
