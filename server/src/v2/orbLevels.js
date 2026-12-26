// Morning Breakout levels exist only after the first 5 minutes. The published idea stays frozen with them unknown;
// these levels are measured from our live IEX bars at 8:35 CT and labelled that way (Alpha Engine's full-market
// bars arrive 16 minutes late). Same rule as the engine: high + 1¢, low − 1¢, goal = 2 × risk.
import { riskPerTradeFor } from './riskOverride.js'
import { sizeLong } from './risk.js'
import { loadRiskProfile } from './settings.js'

const round2 = (v) => Math.round(v * 100) / 100
export const OR_MINUTES = 5

// A thin minute can have no IEX trade, so the last minute's bar may never come. Past this grace the range is measured
// from the bars there are (at least 3 of the 5).
export const OR_GRACE_MS = 2 * 60_000

/**
 * Pure: first-5-minute bars → { entry, stop, goal } or { reason }. The range counts as finished only when its last
 * minute's bar is stored, or the grace after it has passed: measuring early could miss the high or the low.
 */
export function openingRangeLevels(bars, openAt, { now = null } = {}) {
  const open = Date.parse(openAt)
  const end = open + OR_MINUTES * 60_000
  const first = (bars ?? []).filter((b) => { const t = Date.parse(b.ts ?? b.t); return t >= open && t < end })
  const lastMinute = first.some((b) => Date.parse(b.ts ?? b.t) >= end - 60_000)
  const graceOver = now != null && new Date(now).getTime() >= end + OR_GRACE_MS
  if (first.length < 3 || !(lastMinute || graceOver)) return { reason: 'OPENING_RANGE_INCOMPLETE' }
  const hi = Math.max(...first.map((b) => Number(b.high ?? b.h)))
  const lo = Math.min(...first.map((b) => Number(b.low ?? b.l)))
  const entry = round2(hi + 0.01)
  const stop = round2(lo - 0.01)
  const risk = entry - stop
  if (risk < Math.max(0.05, 0.001 * entry)) return { reason: 'STOP_TOO_TIGHT', entry, stop }
  return { entry, stop, goal: round2(entry + 2 * risk), feed: 'iex', bars: first.length }
}

export async function resolveOrb(prisma, { symbol, session, openAt, now = null }) {
  const bars = await prisma.intradayBar.findMany({
    where: { symbol, feed: 'iex', session, ts: { gte: new Date(openAt), lt: new Date(Date.parse(openAt) + OR_MINUTES * 60_000) } },
    orderBy: { ts: 'asc' },
  })
  return openingRangeLevels(bars, openAt, { now })
}

/** Planned or watching Morning Breakout blocks still without levels get a system version once the range is set. */
export async function fillOrbBlocks(prisma, { now = new Date(), openAtFor }) {
  const events = await prisma.calendarEvent.findMany({ where: { state: { in: ['planned', 'watching'] }, kind: 'trade' }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } })
  const filled = []
  for (const e of events) {
    const v = e.versions[0]
    if (!v || v.entryPrice != null || !e.predictionId) continue
    const p = await prisma.setupPrediction.findUnique({ where: { id: e.predictionId } })
    if (p?.setupId !== 'orb' || now < new Date(p.windowStartAt)) continue
    const openAt = openAtFor(e.session)
    if (!openAt) continue
    const lv = await resolveOrb(prisma, { symbol: e.symbol, session: e.session, openAt, now })
    if (lv.entry == null || lv.goal == null) continue
    // The amount the person chose on the Trade screen when they scheduled it; otherwise their risk style's.
    const chosen = Number(v.sizingInputs?.riskCents)
    const riskCents = chosen > 0 ? chosen : await riskPerTradeFor(prisma, { userId: e.userId, session: e.session,
      profileRiskCents: (await loadRiskProfile(prisma, e.userId, now)).riskPerTradeCents })
    const sizing = sizeLong({ entry: lv.entry, stop: lv.stop, goal: lv.goal, riskCents })
    if (!sizing.ok) continue
    const next = await prisma.calendarEventVersion.create({ data: {
      eventId: e.id, version: v.version + 1, author: 'system', mode: v.mode, side: 'long', triggerMode: v.triggerMode,
      entryPrice: lv.entry, stopPrice: lv.stop, goalPrice: lv.goal, windowStartAt: v.windowStartAt, windowEndAt: v.windowEndAt,
      startBufferAt: v.startBufferAt, holdThroughClose: v.holdThroughClose, sizedQty: sizing.qty,
      sizingInputs: { riskCents, reasons: sizing.reasons, levelsFrom: 'iex_opening_range' },
    } })
    await prisma.calendarEvent.update({ where: { id: e.id }, data: { currentVersionId: next.id } })
    filled.push(e.id)
  }
  return filled
}
