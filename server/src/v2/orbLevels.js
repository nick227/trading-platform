// Morning Breakout levels exist only after the first 5 minutes. The published idea stays frozen with them unknown;
// these levels are measured from our live IEX bars at 8:35 CT and labelled that way (Alpha Engine's full-market
// bars arrive 16 minutes late). Same rule as the engine: high + 1¢, low − 1¢, goal = 2 × risk.
import { riskPerTradeFor } from './riskOverride.js'
import { sizeLong, RISK_DEFAULTS } from './risk.js'

const round2 = (v) => Math.round(v * 100) / 100
export const OR_MINUTES = 5

/** Pure: first-5-minute bars → { entry, stop, goal } or { reason }. */
export function openingRangeLevels(bars, openAt) {
  const open = Date.parse(openAt)
  const first = (bars ?? []).filter((b) => { const t = Date.parse(b.ts ?? b.t); return t >= open && t < open + OR_MINUTES * 60_000 })
  if (first.length < 3) return { reason: 'OPENING_RANGE_INCOMPLETE' }
  const hi = Math.max(...first.map((b) => Number(b.high ?? b.h)))
  const lo = Math.min(...first.map((b) => Number(b.low ?? b.l)))
  const entry = round2(hi + 0.01)
  const stop = round2(lo - 0.01)
  const risk = entry - stop
  if (risk < Math.max(0.05, 0.001 * entry)) return { reason: 'STOP_TOO_TIGHT', entry, stop }
  return { entry, stop, goal: round2(entry + 2 * risk), feed: 'iex', bars: first.length }
}

export async function resolveOrb(prisma, { symbol, session, openAt }) {
  const bars = await prisma.intradayBar.findMany({
    where: { symbol, feed: 'iex', session, ts: { gte: new Date(openAt), lt: new Date(Date.parse(openAt) + OR_MINUTES * 60_000) } },
    orderBy: { ts: 'asc' },
  })
  return openingRangeLevels(bars, openAt)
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
    const lv = await resolveOrb(prisma, { symbol: e.symbol, session: e.session, openAt })
    if (lv.entry == null || lv.goal == null) continue
    const profile = await prisma.riskProfile.findUnique({ where: { userId: e.userId } })
    const riskCents = await riskPerTradeFor(prisma, { userId: e.userId, session: e.session, profileRiskCents: (profile ?? RISK_DEFAULTS).riskPerTradeCents })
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
