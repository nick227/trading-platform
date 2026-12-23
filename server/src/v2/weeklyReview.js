/**
 * Weekly Discipline & Slippage Review rollup (read-only).
 * Reuses positionOf / trackedFills from position.js and adherenceOf / entrySlippageOf from tradeMetricRollup.js.
 */
import { positionOf, trackedFills } from './position.js'
import { adherenceOf, entrySlippageOf } from './tradeMetricRollup.js'

const WINDOWS = Object.freeze([
  { id: 'open', label: 'Open (8:30–9:30)', minStart: 510, minEnd: 570 },
  { id: 'mid_morning', label: 'Mid-morning (9:30–11:30)', minStart: 570, minEnd: 690 },
  { id: 'midday', label: 'Midday (11:30–1:30)', minStart: 690, minEnd: 810 },
  { id: 'afternoon', label: 'Afternoon (1:30–3:00)', minStart: 810, minEnd: 900 },
])

const num = (v) => (v == null || v === '' ? null : Number(v))
const sessionString = (d) => d.toISOString().slice(0, 10)

function chicagoMinutesOf(iso) {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d)
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0)
  return h * 60 + m
}

function windowBucketFor(iso) {
  const min = chicagoMinutesOf(iso)
  if (min == null) return null
  for (const w of WINDOWS) {
    if (min >= w.minStart && min < w.minEnd) return w
  }
  return min < WINDOWS[0].minStart ? WINDOWS[0] : WINDOWS.at(-1)
}

/** Pure weekly summary from CalendarEvent rows with current version and fills. */
export function summarizeWeeklyReview(events = [], { days = 7, now = new Date() } = {}) {
  const windowDays = Math.min(30, Math.max(1, Number.isFinite(Number(days)) ? Math.round(Number(days)) : 7))
  const toDate = now instanceof Date ? now : new Date(now)
  const fromDate = new Date(toDate.getTime() - (windowDays - 1) * 86_400_000)
  const fromSession = sessionString(fromDate)
  const toSession = sessionString(toDate)

  let totalTrades = 0
  let closedTrades = 0
  let wins = 0
  let losses = 0
  let scratches = 0
  let realizedPnlCents = 0
  const adherence = { followed: 0, broke: 0, unrated: 0, unplanned: 0, pct: null }
  let slipShareCount = 0
  let slipTotalCents = 0
  let slipBpsCount = 0
  let slipBpsSum = 0
  let totalRSum = 0
  let totalRCount = 0
  let holdMinutesSum = 0
  let holdMinutesCount = 0

  const emptyBucket = () => ({ trades: 0, closed: 0, wins: 0, losses: 0, scratches: 0, pnlCents: 0, rSum: 0, rCount: 0 })
  const scorecardRaw = {
    followed: emptyBucket(),
    broke: emptyBucket(),
    unplanned: emptyBucket(),
    unrated: emptyBucket(),
  }
  const checkInBreakdown = { followed: 0, late: 0, moved_stop: 0, other: 0, unplanned: 0, unrated: 0 }

  const symMap = new Map()
  const winMap = new Map(WINDOWS.map((w) => [w.id, { id: w.id, label: w.label, trades: 0, pnlCents: 0 }]))

  for (const ev of events) {
    if (!ev || ev.kind !== 'trade') continue
    if (ev.session && (ev.session < fromSession || ev.session > toSession)) continue
    const tracked = trackedFills(ev.fills ?? [])
    const v = ev.current ?? ev.versions?.[0] ?? null
    const plannedEntry = num(v?.entryPrice)
    const riskStop = v?.sizingInputs?.riskStop != null ? Number(v.sizingInputs.riskStop) : num(v?.stopPrice)
    const pos = positionOf(tracked, plannedEntry, riskStop)
    if (!pos) continue

    totalTrades += 1
    const adh = adherenceOf(ev)
    adherence[adh] = (adherence[adh] ?? 0) + 1
    if (adh === 'unplanned') checkInBreakdown.unplanned += 1
    else if (adh === 'unrated') checkInBreakdown.unrated += 1
    else if (adh === 'followed') checkInBreakdown.followed += 1
    else if (ev.checkIn === 'late' || ev.checkIn === 'moved_stop' || ev.checkIn === 'other') checkInBreakdown[ev.checkIn] += 1
    else checkInBreakdown.other += 1
    const bucket = scorecardRaw[adh] ?? scorecardRaw.unrated
    bucket.trades += 1

    const slip = entrySlippageOf({ plannedEntry, avgBuy: pos.buy, qty: pos.qty })
    if (slip.entrySlippageCents != null) {
      slipTotalCents += slip.entrySlippageCents
      slipShareCount += pos.qty
    }
    if (slip.entrySlippageBps != null) {
      slipBpsSum += slip.entrySlippageBps
      slipBpsCount += 1
    }

    const sym = String(ev.symbol ?? '').toUpperCase() || '—'
    const sRow = symMap.get(sym) ?? { symbol: sym, trades: 0, pnlCents: 0, wins: 0 }
    sRow.trades += 1

    const wDef = windowBucketFor(pos.boughtAt ?? v?.windowStartAt)
    const wRow = wDef ? winMap.get(wDef.id) : null
    if (wRow) wRow.trades += 1

    if (pos.closed) {
      closedTrades += 1
      realizedPnlCents += pos.realizedCents
      sRow.pnlCents += pos.realizedCents
      bucket.closed += 1
      bucket.pnlCents += pos.realizedCents
      if (wRow) wRow.pnlCents += pos.realizedCents
      if (pos.realizedCents > 0) {
        wins += 1
        sRow.wins += 1
        bucket.wins += 1
      } else if (pos.realizedCents < 0) {
        losses += 1
        bucket.losses += 1
      } else {
        scratches += 1
        bucket.scratches += 1
      }
      if (pos.r != null && Number.isFinite(pos.r)) {
        totalRSum += pos.r
        totalRCount += 1
        bucket.rSum += pos.r
        bucket.rCount += 1
      }
      if (pos.boughtAt && pos.soldAt) {
        const ms = new Date(pos.soldAt).getTime() - new Date(pos.boughtAt).getTime()
        if (Number.isFinite(ms) && ms >= 0) {
          holdMinutesSum += ms / 60_000
          holdMinutesCount += 1
        }
      }
    }
    symMap.set(sym, sRow)
  }

  const finalizeBucket = (b) => ({
    trades: b.trades,
    closed: b.closed,
    wins: b.wins,
    losses: b.losses,
    scratches: b.scratches,
    winRatePct: b.closed > 0 ? Math.round((b.wins / b.closed) * 100) : null,
    pnlCents: b.pnlCents,
    avgR: b.rCount > 0 ? Math.round((b.rSum / b.rCount) * 100) / 100 : null,
    expectancyCents: b.closed > 0 ? Math.round(b.pnlCents / b.closed) : null,
  })
  const disciplineScorecard = {
    followed: finalizeBucket(scorecardRaw.followed),
    broke: finalizeBucket(scorecardRaw.broke),
    unplanned: finalizeBucket(scorecardRaw.unplanned),
    unrated: finalizeBucket(scorecardRaw.unrated),
  }

  const rated = adherence.followed + adherence.broke
  adherence.pct = rated > 0 ? Math.round((adherence.followed / rated) * 100) : null

  return {
    windowDays,
    fromSession,
    toSession,
    totalTrades,
    closedTrades,
    wins,
    losses,
    scratches,
    winRatePct: closedTrades > 0 ? Math.round((wins / closedTrades) * 100) : null,
    avgR: totalRCount > 0 ? Math.round((totalRSum / totalRCount) * 100) / 100 : null,
    avgHoldMinutes: holdMinutesCount > 0 ? Math.round(holdMinutesSum / holdMinutesCount) : null,
    realizedPnlCents,
    adherence,
    checkInBreakdown,
    disciplineScorecard,
    avgEntrySlippageCents: slipShareCount > 0 ? Math.round(slipTotalCents / slipShareCount) : null,
    avgEntrySlippageBps: slipBpsCount > 0 ? Math.round((slipBpsSum / slipBpsCount) * 100) / 100 : null,
    bySymbol: [...symMap.values()].sort((a, b) => b.pnlCents - a.pnlCents || b.trades - a.trades).slice(0, 5),
    byWindow: [...winMap.values()].filter((w) => w.trades > 0),
  }
}

export async function loadWeeklyReview(prisma, { userId, days = 7, now = new Date() } = {}) {
  const windowDays = Math.min(30, Math.max(1, Number.isFinite(Number(days)) ? Math.round(Number(days)) : 7))
  const toDate = now instanceof Date ? now : new Date(now)
  const fromSession = sessionString(new Date(toDate.getTime() - (windowDays - 1) * 86_400_000))
  const toSession = sessionString(toDate)

  const events = await prisma.calendarEvent.findMany({
    where: {
      userId,
      kind: 'trade',
      session: { gte: fromSession, lte: toSession },
      state: { notIn: ['unscheduled', 'cancelled', 'archived'] },
    },
    include: {
      versions: { orderBy: { version: 'desc' }, take: 1 },
      fills: { orderBy: { filledAt: 'asc' } },
    },
  })
  const normalized = events.map((e) => ({ ...e, current: e.versions?.[0] ?? null }))
  return summarizeWeeklyReview(normalized, { days: windowDays, now: toDate })
}
