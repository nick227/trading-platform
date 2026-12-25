// Idea Lab I/O (L6): gathers the inputs for generateTray and runs the promotion contract.
// Past Days history: one year of Alpaca SIP bars per stock (daily + 15-minute; the first 15-minute bar of each
// session is its opening range), fetched once per stock per session and cached in memory.
import { riskPerTradeFor } from './riskOverride.js'
import { generateTray, chaseCheck, pastDayRows, LONG_SHOT_RISK_CAP_CENTS, TIER_LABEL } from './ideaLab.js'
import { loadChart, previousSession, alpacaBarsFetcher } from './chart.js'
import { alpacaAssetFetcher, alpacaAssetListFetcher, alpacaSnapshotFetcher, backfillBucket } from './symbols.js'
import { loadRiskProfile, loadWatchlist } from './settings.js'
import { classifyFeed } from './feedState.js'
import { checkWindow, EventError, setState } from './events.js'
import { sizeLong } from './risk.js'
import { simulationSession, simulationSessionDateAt } from '../execution/simulation/calendar.js'

const historyCache = new Map() // `${symbol}:${session}` -> { value, failedAt }
const DAY_MS = 86_400_000
const RETRY_AFTER_MS = 2 * 60_000
let queue = Promise.resolve() // one history fetch at a time, so ten stocks don't trip the data provider's rate limit

export function barsHistory(args) {
  const run = queue.then(() => fetchHistory(args))
  queue = run.catch(() => {})
  return run
}

async function fetchHistory({ symbol, session, fetchBars }) {
  const key = `${symbol}:${session}`
  const hit = historyCache.get(key)
  if (hit && (hit.value || Date.now() - hit.failedAt < RETRY_AFTER_MS)) return hit.value
  if (!fetchBars) return null
  const end = `${session}T00:00:00Z`
  const start = new Date(Date.parse(end) - 420 * DAY_MS).toISOString()
  let value = null
  try {
    const [daily, q] = await Promise.all([
      fetchBars({ symbol, start, end, timeframe: '1Day' }),
      fetchBars({ symbol, start, end, timeframe: '15Min' }),
    ])
    const first15 = {}; const first30 = {}
    const byT = new Map(q.map((b) => [new Date(b.t).toISOString(), b]))
    const days = daily.map((b) => ({ d: String(b.t).slice(0, 10), o: Number(b.o), h: Number(b.h), l: Number(b.l), c: Number(b.c) })).filter((b) => b.d < session)
    for (const d of days) {
      const cal = simulationSession(d.d)
      if (!cal) continue
      const a = byT.get(new Date(cal.openAt).toISOString()); const b = byT.get(new Date(Date.parse(cal.openAt) + 15 * 60_000).toISOString())
      if (a) first15[d.d] = { h: Number(a.h), l: Number(a.l) }
      if (a && b) first30[d.d] = Math.max(Number(a.h), Number(b.h)) - Math.min(Number(a.l), Number(b.l))
    }
    value = { daily: days, first15, first30 }
  } catch (err) { console.warn('v2_idea_lab_history_failed', symbol, String(err?.message ?? err)) }
  if (historyCache.size > 200) historyCache.clear()
  historyCache.set(key, { value, failedAt: value ? null : Date.now() })
  return value
}

/** Past sessions a history can match against (each needs 20 earlier sessions and a first-15-minute bar). */
export function historySessions(h) {
  if (!h) return 0
  return pastDayRows({ daily: h.daily, first15: h.first15, spyRegime: new Proxy({}, { get: () => 'any' }) }).length
}

/** Everything the L7 backfill needs: asset lookup, snapshots, rate-limited bars, and the year lookup. */
export function defaultSymbolDeps(env = process.env) {
  const limited = async (...args) => { await backfillBucket.take(); return globalThis.fetch(...args) }
  const fetchBars = alpacaBarsFetcher(env, limited)
  return {
    fetchAsset: alpacaAssetFetcher(env), listAssets: alpacaAssetListFetcher(env), fetchSnapshot: alpacaSnapshotFetcher(env), fetchBars,
    loadHistory: (symbol, session) => barsHistory({ symbol, session, fetchBars }), countSessions: historySessions,
  }
}

/** SPY above its 20-session average close (through the prior session) = risk_on. */
function regimes(spyDaily) {
  const out = {}
  let sum = 0 // rolling sum of the 20 closes before i
  for (let i = 0; i < spyDaily.length; i++) {
    if (i >= 20) {
      out[spyDaily[i].d] = spyDaily[i - 1].c >= sum / 20 ? 'risk_on' : 'risk_off'
      sum -= spyDaily[i - 20].c
    }
    sum += spyDaily[i].c
  }
  return out
}

// The tray's bar fetches are not rate-limited, so per-symbol loads run a few at a time, not all at once.
const SYMBOL_CONCURRENCY = 4

/** Like Promise.all(items.map(fn)), with at most `limit` calls in flight; results keep input order. */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  const run = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]) } }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run))
  return out
}
function regimeToday(spyDaily) {
  if (spyDaily.length < 20) return null
  const sma = spyDaily.slice(-20).reduce((a, b) => a + b.c, 0) / 20
  return spyDaily.at(-1).c >= sma ? 'risk_on' : 'risk_off'
}

/** Everything generateTray needs for one user and session. */
export async function trayContext(prisma, { userId, session, now = new Date(), fetchBars = null, sharedIex = true }) {
  const cal = simulationSession(session)
  const today = simulationSessionDateAt(now) === session
  const [profile, watchlist, predictions, events, riskDay, feedRows] = await Promise.all([
    loadRiskProfile(prisma, userId, now), loadWatchlist(prisma, userId),
    prisma.setupPrediction.findMany({ where: { session }, orderBy: [{ windowStartAt: 'asc' }, { symbol: 'asc' }] }),
    prisma.calendarEvent.findMany({ where: { userId, session } }),
    prisma.riskDayState.findUnique({ where: { userId_session: { userId, session } } }),
    prisma.marketFeedState.findMany(),
  ])
  const p = { ...profile, riskPerTradeCents: await riskPerTradeFor(prisma, { userId, session, profileRiskCents: profile.riskPerTradeCents }) }
  const feed = new Map(feedRows.map((r) => [r.symbol, sharedIex
    ? { state: classifyFeed(r, now.getTime()).state, price: r.lastPrice != null ? Number(r.lastPrice) : null }
    : { state: 'NO_FEED', price: null }]))
  const watched = new Set(watchlist)
  const ctx = {
    session, now, today: today && Boolean(cal), openAt: cal?.openAt ?? null, closeAt: cal?.closeAt ?? null, previousSession: previousSession(session),
    closeOutMin: p.closeOutMinutesBeforeClose, riskCents: p.riskPerTradeCents, cooldownUntil: today ? riskDay?.cooldownUntil ?? null : null,
    predictions: predictions.filter((x) => watched.has(x.symbol)),
    promoted: new Set(events.filter((e) => e.originCardId).map((e) => e.originCardId)),
    promotedPredictions: new Set(events.map((e) => e.predictionId).filter(Boolean)),
    symbols: [], spyRegimeToday: null, spyFirst30: null, spyTypicalFirst30: null, feed,
  }
  if (!ctx.today) return ctx
  const spyHist = await barsHistory({ symbol: 'SPY', session, fetchBars })
  const reg = spyHist ? regimes(spyHist.daily) : {}
  ctx.spyRegimeToday = spyHist ? regimeToday(spyHist.daily) : null
  ctx.symbols = await mapLimit(watchlist, SYMBOL_CONCURRENCY, async (symbol) => {
    const [chart, hist] = await Promise.all([
      sharedIex
        ? loadChart(prisma, { symbol, session, now, fetchBars }).catch((err) => { console.warn('v2_idea_lab_chart_failed', symbol, String(err?.message ?? err)); return null })
        : null,
      barsHistory({ symbol, session, fetchBars }),
    ])
    const lv = chart?.levels ?? {}
    return {
      symbol, prevHigh: lv.previousHigh ?? hist?.daily.at(-1)?.h ?? null, prevLow: lv.previousLow ?? hist?.daily.at(-1)?.l ?? null,
      prevClose: lv.previousClose ?? hist?.daily.at(-1)?.c ?? null, typical: lv.typicalRange ?? null, bars: sharedIex ? (chart?.bars ?? []) : [], live: feed.get(symbol) ?? null,
      history: hist ? { daily: hist.daily, rows: pastDayRows({ daily: hist.daily, first15: hist.first15, spyRegime: reg }) } : null,
    }
  })
  const spy = ctx.symbols.find((s) => s.symbol === 'SPY')
  if (spy && spyHist && cal && now.getTime() >= Date.parse(cal.openAt) + 30 * 60_000) {
    const first = spy.bars.filter((b) => Date.parse(b.t) < Date.parse(cal.openAt) + 30 * 60_000)
    if (first.length) ctx.spyFirst30 = Math.max(...first.map((b) => b.h)) - Math.min(...first.map((b) => b.l))
    const past = Object.keys(spyHist.first30).sort().slice(-20).map((d) => spyHist.first30[d])
    if (past.length >= 10) ctx.spyTypicalFirst30 = past.reduce((a, b) => a + b, 0) / past.length
  }
  return ctx
}

export async function loadTray(prisma, { userId, session, now = new Date(), fetchBars = null, sharedIex = true }) {
  const ctx = await trayContext(prisma, { userId, session, now, fetchBars, sharedIex })
  const { cards, countsByTier } = generateTray(ctx)
  const overall = [...ctx.feed.values()].some((f) => f.state === 'LIVE') ? 'LIVE' : ([...ctx.feed.values()][0]?.state ?? 'NO_FEED')
  return { session, generatedAt: now.toISOString(), feedState: overall, countsByTier, cards }
}

const overlaps = (a0, a1, b0, b1) => Date.parse(a0) < Date.parse(b1) && Date.parse(b0) < Date.parse(a1)

/**
 * POST /ideas/tray/:cardId/promote. The card is re-derived on the server; tier, risk cap and practice-only
 * come from that card, never from the request.
 */
export async function promoteCard(prisma, { userId, cardId, body = {}, now = new Date(), fetchBars = null, sharedIex = true }) {
  const session = String(cardId).split(':')[1]
  if (!/^\d{4}-\d{2}-\d{2}$/.test(session ?? '')) throw new EventError('Unknown idea', 'NOT_FOUND', 404)
  const existing = await prisma.calendarEvent.findFirst({ where: { userId, session, originCardId: cardId } })
  if (existing) throw new EventError('This idea is already on your schedule', 'ALREADY_PROMOTED', 409)
  const ctx = await trayContext(prisma, { userId, session, now, fetchBars, sharedIex })
  const { cards } = generateTray({ ...ctx, promoted: new Set() })
  const c = cards.find((x) => x.id === cardId)
  if (!c) throw new EventError('This idea is no longer available — its conditions changed or its window passed', 'CARD_GONE', 409)
  if (c.sourcePredictionId && ctx.promotedPredictions.has(c.sourcePredictionId)) throw new EventError('This idea is already on your schedule', 'ALREADY_PROMOTED', 409)
  if (c.expiresAt && now >= new Date(c.expiresAt)) throw new EventError('This idea’s window has already closed', 'WINDOW_CLOSED', 409)
  const startAt = body.windowStartAt ?? c.suggestedWindow.startAt
  const endAt = body.windowEndAt ?? c.suggestedWindow.endAt

  if (c.kind === 'rule') {
    if (!(Date.parse(endAt) > Date.parse(startAt))) throw new EventError('The window must end after it starts', 'BAD_WINDOW')
    const event = await prisma.calendarEvent.create({
      data: { userId, session, symbol: null, kind: 'rule', state: 'active_rule', predictionId: null, title: c.headline,
        thesis: c.whyLines.map((w) => w.text).join(' '), originTier: 'sit_out', originRuleId: c.ruleId, originCardId: c.id,
        versions: { create: [{ version: 1, author: 'user', windowStartAt: new Date(startAt), windowEndAt: new Date(endAt), sizingInputs: { riskCents: 0, tier: 'sit_out', sourceUrl: c.evidence.sourceUrl ?? null } }] } },
      include: { versions: true },
    })
    const v = event.versions[0]
    await prisma.calendarEvent.update({ where: { id: event.id }, data: { currentVersionId: v.id } })
    const watching = await prisma.calendarEvent.findMany({ where: { userId, session, state: 'watching', kind: 'trade' }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } })
    const hit = watching.filter((e) => e.versions[0] && overlaps(e.versions[0].windowStartAt, e.versions[0].windowEndAt, startAt, endAt))
    if (body.pauseOverlappingAlerts === true) for (const e of hit) await setState(prisma, { userId, eventId: e.id, state: 'planned', now })
    return { event: { ...event, currentVersionId: v.id }, current: v, card: c,
      overlappingEvents: hit.map((e) => ({ id: e.id, symbol: e.symbol, paused: body.pauseOverlappingAlerts === true })),
      chaseCheck: null, pairedWarning: null }
  }

  const targetSession = body.session && /^\d{4}-\d{2}-\d{2}$/.test(String(body.session)) ? String(body.session) : session
  if (targetSession !== session && targetSession < simulationSessionDateAt(now)) {
    throw new EventError('That day is already over', 'PAST_SESSION')
  }
  const profile = await loadRiskProfile(prisma, userId, now)
  const p = { ...profile, riskPerTradeCents: await riskPerTradeFor(prisma, { userId, session: targetSession, profileRiskCents: profile.riskPerTradeCents }) }
  const window = checkWindow(targetSession, startAt, endAt, now, p.closeOutMinutesBeforeClose)
  const L = c.levels ?? {}
  const num = (v, d) => (v == null || v === '' ? d : Number(v))
  const levels = { entryPrice: num(body.entryPrice, L.entryPrice), stopPrice: num(body.stopPrice, L.stopPrice), goalPrice: num(body.goalPrice, L.goalPrice) }
  const cleanText = (val, max, label) => {
    if (val == null) return null
    const t = String(val).trim().replace(/\s+/g, ' ')
    if (t.length > max) throw new EventError(`${label} can be at most ${max} characters`, 'TOO_LONG')
    return t || null
  }
  const defaultTitle = c.tier === 'tested' ? null : c.headline.replace(`${c.symbol} · `, '')
  const title = 'title' in (body ?? {}) ? cleanText(body.title, 80, 'The title') : defaultTitle
  const thesis = 'thesis' in (body ?? {}) ? cleanText(body.thesis, 500, 'The note') : null
  const riskCents = c.tier === 'long_shot' ? Math.min(LONG_SHOT_RISK_CAP_CENTS, p.riskPerTradeCents) : p.riskPerTradeCents
  const awaitingOrb = c.tier === 'tested' && c.ruleId === 'orb' && levels.entryPrice == null
  let sizing = null
  if (!awaitingOrb) {
    sizing = sizeLong({ entry: levels.entryPrice, stop: levels.stopPrice, goal: levels.goalPrice, riskCents })
    if (!sizing.ok) throw new EventError('These levels don’t size within your risk per trade', 'BAD_LEVELS', 400, sizing.reasons)
  }
  const event = await prisma.calendarEvent.create({
    data: { userId, session: targetSession, symbol: c.symbol, kind: 'trade', state: 'planned', predictionId: c.sourcePredictionId ?? null,
      title, thesis, originTier: c.tier, originRuleId: c.ruleId, originCardId: c.id,
      versions: { create: [{ version: 1, author: 'user', ...levels, windowStartAt: window.start, windowEndAt: window.end, sizedQty: sizing?.qty ?? null,
        sizingInputs: { riskCents, riskStop: levels.stopPrice, practiceOnly: c.practiceOnly, tier: c.tier, reasons: sizing?.reasons ?? [] } }] } },
    include: { versions: true },
  })
  const v = event.versions[0]
  await prisma.calendarEvent.update({ where: { id: event.id }, data: { currentVersionId: v.id } })
  await prisma.alertFire.create({ data: { eventId: event.id, versionId: v.id, kind: 'promoted', feed: 'user' } })

  let pairedWarning = null
  if (c.pairedCardId) {
    const sib = await prisma.calendarEvent.findFirst({ where: { userId, session, originCardId: c.pairedCardId, state: { in: ['planned', 'watching', 'in_trade'] } } })
    if (sib) pairedWarning = { siblingEventId: sib.id, message: `You already have the opposite level on ${c.symbol} planned — double-check before watching both.` }
  }
  const f = ctx.feed.get(c.symbol)
  const chase = awaitingOrb ? null : chaseCheck({ feedState: f?.state, livePrice: f?.price ?? null, ...levels, riskCents })
  return { event: { ...event, currentVersionId: v.id }, current: v, card: c, chaseCheck: chase, pairedWarning, overlappingEvents: [], tierLabel: TIER_LABEL[c.tier] }
}
