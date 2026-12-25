// Calendar block writes (Slice A). Every content change is a new immutable CalendarEventVersion;
// state changes (watching, paused, skipped) are logged as AlertFire rows (kind armed/paused/skipped, feed 'user').
import { riskPerTradeFor } from './riskOverride.js'
import { sizeLong, canEnter } from './risk.js'
import { resolveOrb } from './orbLevels.js'
import { simulationSession, isSimulationTradingDay, simulationSessionDateAt } from '../execution/simulation/calendar.js'
import { knownSymbol } from './symbols.js'
import { loadRiskProfile } from './settings.js'
import { DeskError } from './deskError.js'

export class EventError extends DeskError {
  constructor(message, code, statusCode = 400, reasons = null) { super(message, code, statusCode, { reasons: reasons ?? undefined }); this.reasons = reasons }
}

const LEVEL_KEYS = ['entryPrice', 'stopPrice', 'goalPrice']
const EDITABLE = [...LEVEL_KEYS, 'triggerMode', 'startBufferAt', 'holdThroughClose']
const SKIP_REASONS = new Set(['news', 'chop', 'late', 'other'])
const ACTIVE = ['watching', 'in_trade']
const TITLE_MAX = 80
const THESIS_MAX = 500
const CLOSE_OUT_MIN = 5
const LONG_SHOT_CAP_CENTS = 2500
const todaySession = (now) => simulationSessionDateAt(now)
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
    loadRiskProfile(prisma, userId),
    prisma.riskDayState.findUnique({ where: { userId_session: { userId, session } } }),
  ])
  const riskCents = await riskPerTradeFor(prisma, { userId, session, profileRiskCents: profile.riskPerTradeCents })
  return { profile, day, riskCents, closeOutMin: profile.closeOutMinutesBeforeClose }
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
export async function planFromIdea(prisma, { userId, predictionId, skip = null, overrides = null, now = new Date() }) {
  const p = await prisma.setupPrediction.findUnique({ where: { id: predictionId } })
  if (!p) throw new EventError('Idea not found', 'NOT_FOUND', 404)
  if (skip && !SKIP_REASONS.has(skip)) throw new EventError('Pick a reason: news, chop, late or other', 'BAD_REASON')

  const ov = overrides && typeof overrides === 'object' ? overrides : null
  const hasLevelOv = Boolean(ov && LEVEL_KEYS.some((k) => k in ov && ov[k] !== undefined))
  const hasWindowOv = Boolean(ov && (ov.windowStartAt != null || ov.windowEndAt != null))
  const hasOverrides = Boolean(hasLevelOv || hasWindowOv || (ov && (ov.session || 'title' in ov || 'thesis' in ov)))

  const targetSession = ov?.session || p.session
  if (!skip && ov?.session) {
    tradingSession(targetSession)
    if (targetSession < todaySession(now)) throw new EventError('That day is already over', 'PAST_SESSION')
  }
  const ctx = await riskContext(prisma, userId, targetSession)
  const { closeOutMin } = ctx
  // The amount the user chose on the Trade screen (cockpit lift); otherwise their risk style's amount.
  const ownRisk = ov?.riskCents
  if (ownRisk != null && !(Number.isInteger(ownRisk) && ownRisk >= 1_000 && ownRisk <= 5_000_000)) {
    throw new EventError('Risk must be between $10 and $50,000', 'BAD_RISK', 400)
  }
  const riskCents = ownRisk ?? ctx.riskCents
  let window
  if (!skip && hasWindowOv) {
    window = checkWindow(targetSession, ov.windowStartAt ?? p.windowStartAt, ov.windowEndAt ?? p.windowEndAt, now, closeOutMin)
  } else {
    if (now >= new Date(p.windowEndAt)) throw new EventError('This idea’s window has already closed', 'WINDOW_CLOSED', 409)
    window = { start: p.windowStartAt, end: p.windowEndAt }
  }

  let rules = p.rules ?? {}
  if (p.setupId === 'orb' && rules.entry == null && now >= new Date(p.windowStartAt)) {
    const openAt = simulationSession(p.session)?.openAt
    const lv = openAt ? await resolveOrb(prisma, { symbol: p.symbol, session: p.session, openAt }) : {}
    if (lv.entry != null && lv.goal != null) rules = lv
  }
  const baseLevels = { entryPrice: n(rules.entry), stopPrice: n(rules.stop), goalPrice: n(rules.goal) }
  const levels = hasLevelOv ? levelsFrom(ov, baseLevels) : baseLevels
  const title = ov && 'title' in ov ? text(ov.title, TITLE_MAX, 'The title') : null
  const thesis = ov && 'thesis' in ov ? text(ov.thesis, THESIS_MAX, 'The note') : null

  const existing = await prisma.calendarEvent.findFirst({ where: { userId, predictionId } })
  if (existing) {
    if (skip) return setState(prisma, { userId, eventId: existing.id, state: 'skipped', reason: skip })
    if (existing.state === 'unscheduled') {
      return scheduleBlock(prisma, {
        userId,
        eventId: existing.id,
        body: {
          windowStartAt: window.start,
          windowEndAt: window.end,
          ...levels,
          ...(ov && 'title' in ov ? { title } : {}),
          ...(ov && 'thesis' in ov ? { thesis } : {}),
        },
        now,
      })
    }
    if (existing.state === 'planned' && hasOverrides) {
      return editBlock(prisma, {
        userId,
        eventId: existing.id,
        changes: {
          ...levels,
          windowStartAt: window.start,
          windowEndAt: window.end,
          ...(ov && 'title' in ov ? { title } : {}),
          ...(ov && 'thesis' in ov ? { thesis } : {}),
        },
      })
    }
    return loadOwned(prisma, userId, existing.id)
  }

  const { qty, sizing } = sizeFor(levels, riskCents)
  if (hasLevelOv && sizing && !sizing.ok) {
    throw new EventError('These levels don’t size within your risk per trade', 'BAD_LEVELS', 400, sizing.reasons)
  }
  const event = await prisma.calendarEvent.create({
    data: {
      userId, session: targetSession, symbol: p.symbol, kind: 'trade', predictionId: p.id,
      state: skip ? 'skipped' : 'planned', skipReason: skip, title, thesis,
      versions: { create: [{ version: 1, author: 'user', ...levels, windowStartAt: window.start, windowEndAt: window.end,
        sizedQty: qty, sizingInputs: sizing ? { riskCents, reasons: sizing.reasons } : (ownRisk != null ? { riskCents } : undefined) }] },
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
  if (event.state === 'archived') throw new EventError('Restore this draft before editing it', 'ARCHIVED', 409)
  const data = {}
  for (const k of EDITABLE) if (k in (changes ?? {})) data[k] = changes[k]
  for (const k of LEVEL_KEYS) if (k in data) data[k] = n(data[k])
  if ('triggerMode' in data && !['cross', 'bar_close'].includes(data.triggerMode)) throw new EventError('Unknown trigger', 'BAD_TRIGGER')
  if ('startBufferAt' in data) data.startBufferAt = data.startBufferAt ? new Date(data.startBufferAt) : null
  if ('holdThroughClose' in data) data.holdThroughClose = Boolean(data.holdThroughClose)
  if (event.state === 'unscheduled' && changes && ('windowEndAt' in changes || 'windowStartAt' in changes)) {
    throw new EventError('Use Place on grid to give this block a time', 'BAD_TRANSITION', 409)
  }
  const eventData = {}
  // Editing a draft restarts its auto-archive age (L9).
  if (event.state === 'unscheduled') eventData.lastTouchedSession = simulationSessionDateAt(new Date())
  if (changes && 'title' in changes) eventData.title = text(changes.title, TITLE_MAX, 'The title')
  if (changes && 'thesis' in changes) eventData.thesis = text(changes.thesis, THESIS_MAX, 'The note')
  if (changes && ('windowStartAt' in changes || 'windowEndAt' in changes)) {
    const start = changes.windowStartAt != null ? new Date(changes.windowStartAt) : new Date(current.windowStartAt)
    const end = changes.windowEndAt != null ? new Date(changes.windowEndAt) : new Date(current.windowEndAt)
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) {
      throw new EventError('Pick a start and an end time', 'WINDOW_REQUIRED')
    }
    const { closeOutMin } = await riskContext(prisma, userId, event.session)
    const cal = simulationSession(event.session)
    if (!(end > start)) throw new EventError('The window must end after it starts', 'BAD_WINDOW')
    if (cal && start.getTime() < Date.parse(cal.openAt)) throw new EventError('The window has to start after the open', 'WINDOW_OUTSIDE_SESSION')
    if (cal && end.getTime() > Date.parse(cal.closeAt) - closeOutMin * 60_000) throw new EventError('The window can’t run past the close-out', 'BAD_WINDOW')
    data.windowStartAt = start
    data.windowEndAt = end
  }
  const levels = { entryPrice: n(current?.entryPrice), stopPrice: n(current?.stopPrice), goalPrice: n(current?.goalPrice), ...pick(data, LEVEL_KEYS) }
  const ctx = await riskContext(prisma, userId, event.session)
  // A Long Shot keeps its $25 cap and practice-only flag through every edit (L6).
  const capped = event.originTier === 'long_shot'
  const riskCents = capped ? Math.min(LONG_SHOT_CAP_CENTS, ctx.riskCents) : ctx.riskCents
  const { qty, sizing } = sizeFor(levels, riskCents)
  if (sizing && !sizing.ok) throw new EventError('These levels don’t size within your risk per trade', 'BAD_LEVELS', 400, sizing.reasons)
  const next = await prisma.calendarEventVersion.create({
    data: {
      eventId, version: (current?.version ?? 0) + 1, author,
      mode: current?.mode ?? 'watching', side: 'long', triggerMode: current?.triggerMode ?? 'cross',
      entryRule: current?.entryRule ?? undefined, windowStartAt: current.windowStartAt, windowEndAt: current.windowEndAt,
      startBufferAt: current?.startBufferAt ?? null, holdThroughClose: current?.holdThroughClose ?? false,
      ...data, ...levels, sizedQty: qty,
      sizingInputs: sizing ? { ...keepFlags(current?.sizingInputs), riskCents, reasons: sizing.reasons, ...(capped ? { practiceOnly: true, tier: 'long_shot' } : {}), ...(note ? { note } : {}) } : undefined,
    },
  })
  await prisma.calendarEvent.update({ where: { id: eventId }, data: { currentVersionId: next.id, ...eventData } })
  if (event.predictionId) {
    const diff = {}
    for (const k of LEVEL_KEYS) if (n(current?.[k]) !== levels[k]) diff[k] = { before: n(current?.[k]), after: levels[k] }
    if (Object.keys(diff).length) {
      await prisma.predictionAdjustment.create({ data: { predictionId: event.predictionId, eventVersionId: next.id, author, diff } })
    }
  }
  return { event: { ...event, ...eventData, currentVersionId: next.id }, current: next }
}

/** Flags that survive an edit (practice-only, tier); the planned-stop anchor is re-derived from the new stop. */
function keepFlags(si) { return si ? { ...(si.practiceOnly ? { practiceOnly: true } : {}), ...(si.tier ? { tier: si.tier } : {}) } : {} }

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
  } else if (state === 'unscheduled') {
    if (ACTIVE.includes(from)) throw new EventError('Pause watching before moving this block off the grid', 'ACTIVE_BLOCK', 409)
    if (from !== 'planned') throw new EventError('Only a planned block can go back to Unscheduled', 'BAD_TRANSITION', 409)
  } else if (state === 'skipped') {
    if (!['planned', 'watching', 'unscheduled'].includes(from)) throw new EventError('This block can’t be skipped now', 'BAD_TRANSITION', 409)
    if (!SKIP_REASONS.has(reason)) throw new EventError('Pick a reason: news, chop, late or other', 'BAD_REASON')
  } else {
    throw new EventError('Unknown state', 'BAD_STATE')
  }
  const updated = await prisma.calendarEvent.update({ where: { id: eventId }, data: { state, skipReason: state === 'skipped' ? reason : event.skipReason,
    ...(state === 'unscheduled' ? { lastTouchedSession: simulationSessionDateAt(now) } : {}) } })
  await logState(prisma, event, current.id, { watching: 'armed', planned: 'paused', unscheduled: 'unscheduled' }[state] ?? 'skipped')
  return { event: updated, current }
}

// ── Custom blocks and the Unscheduled tray (L4) ─────────────────────────────────────────────────────────────
// A custom block is the user's own plan: no idea behind it, sized to their risk per trade. It can sit in the
// tray with no window ('unscheduled'; never watched or alerted) until it is placed on a day's grid ('planned').

function text(v, max, label) {
  if (v == null) return null
  const t = String(v).trim().replace(/\s+/g, ' ')
  if (t.length > max) throw new EventError(`${label} can be at most ${max} characters`, 'TOO_LONG')
  return t || null
}

function tradingSession(session) {
  try { if (isSimulationTradingDay(session)) return simulationSession(session) } catch { /* outside the calendar */ }
  throw new EventError('The market isn’t open that day', 'MARKET_CLOSED')
}

/** Window rules for a block on the grid: inside the regular session, ends by the close-out, not already over. */
export function checkWindow(session, startAt, endAt, now = new Date(), closeOutMin = CLOSE_OUT_MIN) {
  if (startAt == null || endAt == null) throw new EventError('Pick a start and an end time', 'WINDOW_REQUIRED')
  const start = new Date(startAt); const end = new Date(endAt)
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) throw new EventError('Pick a start and an end time', 'WINDOW_REQUIRED')
  const cal = tradingSession(session)
  const closeOut = Date.parse(cal.closeAt) - closeOutMin * 60_000
  if (start.getTime() < Date.parse(cal.openAt)) throw new EventError('The window has to start after the open', 'WINDOW_OUTSIDE_SESSION')
  if (!(end > start)) throw new EventError('The window must end after it starts', 'BAD_WINDOW')
  if (end.getTime() > closeOut) throw new EventError('The window can’t run past the close-out', 'WINDOW_PAST_CLOSEOUT')
  if (now >= end) throw new EventError('That window has already ended', 'WINDOW_CLOSED', 409)
  return { start, end }
}

function levelsFrom(body, base = {}) {
  const out = { ...base }
  for (const k of LEVEL_KEYS) if (k in (body ?? {})) out[k] = n(body[k])
  return out
}

/** "+ New idea": POST /events { custom: true, symbol, session?, title?, thesis?, state?, window?, levels? }. */
export async function createCustom(prisma, { userId, body = {}, now = new Date() }) {
  if (body.predictionId) throw new EventError('Send either an idea or a custom block, not both', 'BAD_REQUEST')
  const symbol = String(body.symbol ?? '').trim().toUpperCase()
  if (!(await knownSymbol(prisma, symbol))) throw new EventError(`${symbol || 'That'} isn’t a stock the desk knows — add it to your watchlist or look it up first`, 'BAD_SYMBOL')
  const today = todaySession(now)
  const session = body.session ?? today
  tradingSession(session)
  if (session < today) throw new EventError('That day is already over', 'PAST_SESSION')
  const state = body.state ?? 'unscheduled'
  if (!['unscheduled', 'planned'].includes(state)) throw new EventError('A new block starts unscheduled or planned', 'BAD_STATE')
  const title = text(body.title, TITLE_MAX, 'The title')
  const thesis = text(body.thesis, THESIS_MAX, 'The note')
  const triggerMode = body.triggerMode ?? 'cross'
  if (!['cross', 'bar_close'].includes(triggerMode)) throw new EventError('Unknown trigger', 'BAD_TRIGGER')
  const { riskCents, closeOutMin } = await riskContext(prisma, userId, session)
  let window = { start: null, end: null }
  if (state === 'planned') window = checkWindow(session, body.windowStartAt, body.windowEndAt, now, closeOutMin)
  else if (body.windowStartAt != null || body.windowEndAt != null) window = checkWindow(session, body.windowStartAt, body.windowEndAt, new Date(0), closeOutMin)
  const levels = levelsFrom(body, { entryPrice: null, stopPrice: null, goalPrice: null })
  const { qty, sizing } = sizeFor(levels, riskCents)
  if (sizing && !sizing.ok) throw new EventError('These levels don’t size within your risk per trade', 'BAD_LEVELS', 400, sizing.reasons)
  const event = await prisma.calendarEvent.create({
    data: {
      userId, session, symbol, kind: 'trade', predictionId: null, state, title, thesis, lastTouchedSession: simulationSessionDateAt(now),
      versions: { create: [{ version: 1, author: 'user', triggerMode, ...levels, windowStartAt: window.start, windowEndAt: window.end,
        holdThroughClose: Boolean(body.holdThroughClose), sizedQty: qty, sizingInputs: sizing ? { riskCents, reasons: sizing.reasons } : undefined }] },
    },
    include: { versions: true },
  })
  const v = event.versions[0]
  await prisma.calendarEvent.update({ where: { id: event.id }, data: { currentVersionId: v.id } })
  await logState(prisma, event, v.id, 'created')
  return { event: { ...event, currentVersionId: v.id }, current: v }
}

/**
 * "Place on grid": unscheduled → planned with a window (a new version). A block saved on an earlier day moves
 * to the window's day, which must be today or later.
 */
export async function scheduleBlock(prisma, { userId, eventId, body = {}, now = new Date() }) {
  const { event, current } = await loadOwned(prisma, userId, eventId)
  if (event.state !== 'unscheduled') throw new EventError('Only an unscheduled block can be placed on the grid', 'BAD_TRANSITION', 409)
  if (body.windowStartAt == null || body.windowEndAt == null) throw new EventError('Pick a start and an end time', 'WINDOW_REQUIRED')
  const session = simulationSessionDateAt(new Date(body.windowStartAt).toISOString())
  if (session < todaySession(now)) throw new EventError('That day is already over', 'PAST_SESSION')
  const { riskCents, closeOutMin } = await riskContext(prisma, userId, session)
  const window = checkWindow(session, body.windowStartAt, body.windowEndAt, now, closeOutMin)
  const levels = levelsFrom(body, { entryPrice: n(current?.entryPrice), stopPrice: n(current?.stopPrice), goalPrice: n(current?.goalPrice) })
  const { qty, sizing } = sizeFor(levels, riskCents)
  if (sizing && !sizing.ok) throw new EventError('These levels don’t size within your risk per trade', 'BAD_LEVELS', 400, sizing.reasons)
  const next = await prisma.calendarEventVersion.create({
    data: {
      eventId, version: (current?.version ?? 0) + 1, author: 'user', mode: current?.mode ?? 'watching', side: 'long',
      triggerMode: current?.triggerMode ?? 'cross', entryRule: current?.entryRule ?? undefined,
      windowStartAt: window.start, windowEndAt: window.end, startBufferAt: null, holdThroughClose: current?.holdThroughClose ?? false,
      ...levels, sizedQty: qty, sizingInputs: sizing ? { riskCents, reasons: sizing.reasons } : undefined,
    },
  })
  const titlePatch = 'title' in (body ?? {}) ? { title: text(body.title, TITLE_MAX, 'The title') } : {}
  const thesisPatch = 'thesis' in (body ?? {}) ? { thesis: text(body.thesis, THESIS_MAX, 'The note') } : {}
  const updated = await prisma.calendarEvent.update({ where: { id: eventId }, data: { state: 'planned', session, currentVersionId: next.id, ...titlePatch, ...thesisPatch } })
  await logState(prisma, event, next.id, 'scheduled')
  return { event: updated, current: next }
}

/** Delete from the tray: a soft cancel, only for an unscheduled block with no fills. */
export async function cancelBlock(prisma, { userId, eventId }) {
  const { event, current } = await loadOwned(prisma, userId, eventId)
  const fills = await prisma.tradeFill.count({ where: { eventId } })
  if (!['unscheduled', 'active_rule', 'archived'].includes(event.state) || fills > 0) throw new EventError('Only an unscheduled block with no trades can be deleted', 'CANCEL_REFUSED', 409)
  const updated = await prisma.calendarEvent.update({ where: { id: eventId }, data: { state: 'cancelled' } })
  await logState(prisma, event, current?.id ?? null, 'cancelled')
  return { event: updated, current }
}
