// L7: who gets the 30 free IEX stream slots, shared by every user.
//
//   1. the core 10, always pinned
//   2. then, in order, up to 20 more:
//        a. symbols with a Watching or In-trade block today (never displaced by anything below)
//        b. symbols open in Live in the last 2 minutes
//        c. saved stream-eligible watchlist symbols (positions 1–10), most recently used first
//   3. everything else wanted is polled every 15 s and labelled DELAYED — never LIVE.
import { UNIVERSE } from '../../../server/src/v2/feedState.js'

export const STREAM_SLOTS = 30
export const VIEWING_MS = 2 * 60_000
export const STREAM_ELIGIBLE = 10

/** Pure: { stream, poll } from the demand lists (each already in priority order, may overlap). */
export function allocate({ core = UNIVERSE, armed = [], viewing = [], recent = [], slots = STREAM_SLOTS }) {
  const stream = [...core]
  const seen = new Set(stream)
  const wanted = []
  for (const s of [...armed, ...viewing, ...recent]) if (!seen.has(s)) { seen.add(s); wanted.push(s) }
  const room = Math.max(0, slots - stream.length)
  return { stream: [...stream, ...wanted.slice(0, room)], poll: wanted.slice(room) }
}

/** The demand lists from the database. */
export async function loadDemand(prisma, { now = new Date() } = {}) {
  const [armedRows, viewedRows, saved] = await Promise.all([
    prisma.calendarEvent.findMany({ where: { state: { in: ['watching', 'in_trade'] }, kind: 'trade' }, select: { symbol: true, updatedAt: true }, orderBy: { updatedAt: 'desc' } }),
    prisma.symbolBackfillStatus.findMany({ where: { lastViewedAt: { gte: new Date(now.getTime() - VIEWING_MS) } }, select: { symbol: true, lastViewedAt: true }, orderBy: { lastViewedAt: 'desc' } }),
    prisma.userWatchlistItem.findMany({ where: { sortOrder: { lt: STREAM_ELIGIBLE } }, select: { symbol: true, createdAt: true }, orderBy: { createdAt: 'desc' } }),
  ])
  const lastUsed = new Map((await prisma.symbolBackfillStatus.findMany({ where: { symbol: { in: saved.map((r) => r.symbol) } }, select: { symbol: true, lastViewedAt: true } }))
    .map((r) => [r.symbol, r.lastViewedAt ? new Date(r.lastViewedAt).getTime() : 0]))
  // Most recently used: last opened in Live, then most recently saved.
  const recent = [...saved].sort((a, b) => (lastUsed.get(b.symbol) ?? 0) - (lastUsed.get(a.symbol) ?? 0) || new Date(b.createdAt) - new Date(a.createdAt))
  return {
    armed: armedRows.map((r) => r.symbol).filter(Boolean),
    viewing: viewedRows.map((r) => r.symbol),
    recent: recent.map((r) => r.symbol),
  }
}

/**
 * The allocation as the health record reports it: counts per tier and why each symbol has its slot.
 * core = pinned 10, dynamic = the next ≤ 20 streamed slots, overflow = polled every 15 s (DELAYED).
 */
export function slotSnapshot({ core = UNIVERSE, armed = [], viewing = [], recent = [] }, { stream, poll }, at = new Date()) {
  const reason = (s) => (core.includes(s) ? 'core' : armed.includes(s) ? 'armed' : viewing.includes(s) ? 'open_in_live' : recent.includes(s) ? 'watchlist' : 'other')
  const coreSet = new Set(core)
  const dynamic = stream.filter((s) => !coreSet.has(s))
  return {
    at: at.toISOString(), limit: STREAM_SLOTS,
    corePinned: stream.filter((s) => coreSet.has(s)).length, dynamicUsed: dynamic.length, overflowCount: poll.length,
    stream: stream.map((s) => ({ symbol: s, tier: coreSet.has(s) ? 'core' : 'dynamic', reason: reason(s) })),
    poll: poll.map((s) => ({ symbol: s, tier: 'overflow', reason: reason(s) })),
  }
}
