// Chart data for the Details panel (Slice B): today's 1-minute candles plus the previous session,
// with the reference levels the setups use. Today comes from IntradayBar (IEX, the worker's live stream);
// a finished session with no stored bars is fetched once from Alpaca SIP history and cached as feed 'sip'.
import { simulationSession, isSimulationTradingDay } from '../execution/simulation/calendar.js'

const DAY_MS = 86_400_000
const SIP_DELAY_MS = 16 * 60_000
const n = (v) => (v == null ? null : Number(v))

export function previousSession(session) {
  let t = Date.parse(`${session}T12:00:00Z`)
  for (let i = 0; i < 10; i += 1) {
    t -= DAY_MS
    const s = new Date(t).toISOString().slice(0, 10)
    if (isSimulationTradingDay(s)) return s
  }
  return null
}

/** Regular-hours bars only, oldest first, as plain numbers. */
function regular(rows, cal) {
  if (!cal) return []
  const open = Date.parse(cal.openAt)
  const close = Date.parse(cal.closeAt)
  return rows
    .map((r) => ({ t: new Date(r.ts).toISOString(), o: n(r.open), h: n(r.high), l: n(r.low), c: n(r.close), v: Number(r.volume ?? 0) }))
    .filter((b) => { const t = Date.parse(b.t); return t >= open && t < close })
    .sort((a, b) => Date.parse(a.t) - Date.parse(b.t))
}

/** Session VWAP (typical price × volume), opening range (first 5 minutes), high/low/close. */
export function sessionLevels(bars) {
  if (!bars.length) return null
  let pv = 0
  let vol = 0
  const vwap = bars.map((b) => {
    const typical = (b.h + b.l + b.c) / 3
    pv += typical * (b.v || 1); vol += b.v || 1
    return { t: b.t, p: Math.round((pv / vol) * 10_000) / 10_000 }
  })
  const first = bars.filter((b) => Date.parse(b.t) < Date.parse(bars[0].t) + 5 * 60_000)
  return {
    high: Math.max(...bars.map((b) => b.h)), low: Math.min(...bars.map((b) => b.l)), close: bars.at(-1).c, open: bars[0].o,
    openingRange: { high: Math.max(...first.map((b) => b.h)), low: Math.min(...first.map((b) => b.l)) },
    vwap,
  }
}

async function storedBars(prisma, symbol, session) {
  const rows = await prisma.intradayBar.findMany({ where: { symbol, session }, orderBy: { ts: 'asc' } })
  const iex = rows.filter((r) => r.feed === 'iex')
  const sip = rows.filter((r) => r.feed === 'sip')
  return sip.length >= iex.length ? { rows: sip, feed: sip.length ? 'sip' : null } : { rows: iex, feed: 'iex' }
}

/** A session's stored regular-hours 1-minute bars (no fetching). For the rituals' trade review. */
export async function sessionBars(prisma, symbol, session) {
  return regular((await storedBars(prisma, symbol, session)).rows, simulationSession(session))
}

/** Fetch a finished session's SIP minute bars once and cache them. */
async function ensureHistory(prisma, { symbol, session, now, fetchBars }) {
  const cal = simulationSession(session)
  if (!cal || !fetchBars) return
  if (now.getTime() < Date.parse(cal.closeAt) + SIP_DELAY_MS) return
  const bars = await fetchBars({ symbol, start: cal.openAt, end: cal.closeAt })
  if (!bars.length) return
  await prisma.intradayBar.createMany({
    skipDuplicates: true,
    data: bars.map((b) => ({ symbol, feed: 'sip', ts: new Date(b.t), session, open: b.o, high: b.h, low: b.l, close: b.c,
      volume: BigInt(Math.round(b.v ?? 0)), vwap: b.vw ?? null, tradeCount: b.n ?? null })),
  })
}

const typicalCache = new Map() // `${symbol}:${session}` -> { typicalRange, typicalSessions } | null

/** Average daily high-to-low over the 20 sessions before `session` (measured, from daily bars). */
export async function typicalDailyRange({ symbol, session, fetchBars, sessions = 20 }) {
  const key = `${symbol}:${session}`
  if (typicalCache.has(key)) return typicalCache.get(key)
  if (!fetchBars) return null
  const end = `${session}T00:00:00Z`
  const start = new Date(Date.parse(end) - 45 * 86_400_000).toISOString()
  const days = (await fetchBars({ symbol, start, end, timeframe: '1Day' })).filter((b) => b.t < end).slice(-sessions)
  const last5 = days.slice(-5).map((b) => ({ d: String(b.t).slice(0, 10), h: Number(b.h), l: Number(b.l), c: Number(b.c) }))
  const value = days.length >= Math.min(10, sessions)
    ? { typicalRange: Math.round((days.reduce((a, b) => a + (b.h - b.l), 0) / days.length) * 100) / 100, typicalSessions: days.length,
      fiveDay: last5.length === 5 ? { high: Math.max(...last5.map((b) => b.h)), low: Math.min(...last5.map((b) => b.l)), sessions: last5 } : null }
    : null
  if (typicalCache.size > 500) typicalCache.clear()
  typicalCache.set(key, value)
  return value
}

const movesCache = new Map() // `${symbol}:${through}` -> past 5-session moves | null

const quantile = (sorted, q) => {
  const i = (sorted.length - 1) * q
  const lo = Math.floor(i)
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (i - lo)
}

/**
 * Measured history, not a forecast: how far the close moved over every 5-session window in the last `sessions`
 * sessions up to and including `through`, from daily closes. Windows overlap, so `windows` counts overlapping
 * samples; `independent_windows` is the non-overlapping count. Raw closes (no dividend adjustment).
 */
export function fiveSessionMoves(closes, { horizon = 5 } = {}) {
  if (closes.length < horizon + 60) return null
  const moves = []
  for (let i = horizon; i < closes.length; i++) moves.push(closes[i].c / closes[i - horizon].c - 1)
  const abs = moves.map(Math.abs).sort((a, b) => a - b)
  return {
    within_80pct_of_windows: quantile(abs, 0.8), within_50pct_of_windows: quantile(abs, 0.5),
    largest_drop: Math.min(...moves), largest_rise: Math.max(...moves),
    windows: moves.length, independent_windows: Math.floor(moves.length / horizon),
    first_session: closes[0].d, last_session: closes.at(-1).d, last_close: closes.at(-1).c,
  }
}

export async function pastFiveSessionMoves({ symbol, through, fetchBars, sessions = 250 }) {
  const key = `${symbol}:${through}`
  if (movesCache.has(key)) return movesCache.get(key)
  if (!fetchBars) return null
  const end = new Date(Date.parse(`${through}T00:00:00Z`) + 86_400_000).toISOString()
  const start = new Date(Date.parse(end) - 400 * 86_400_000).toISOString()
  const days = (await fetchBars({ symbol, start, end, timeframe: '1Day' }))
    .map((b) => ({ d: String(b.t).slice(0, 10), c: Number(b.c) }))
    .filter((b) => b.d <= through && b.c > 0)
    .slice(-(sessions + 5))
  const value = fiveSessionMoves(days)
  if (movesCache.size > 200) movesCache.clear()
  movesCache.set(key, value)
  return value
}

export async function loadChart(prisma, { symbol, session, now = new Date(), fetchBars = null }) {
  if (!/^[A-Z]{1,5}(\.[A-Z]{1,2})?$/.test(symbol ?? '')) { const e = new Error('Unknown stock'); e.statusCode = 400; throw e }
  const prev = previousSession(session)
  const cal = simulationSession(session)
  const prevCal = prev ? simulationSession(prev) : null

  // Today's bars, the prior session's bars and the typical range are independent: load them together.
  const [today, before, typical] = await Promise.all([
    (async () => {
      const t = await storedBars(prisma, symbol, session)
      if (!cal || t.rows.length) return t
      await safe(() => ensureHistory(prisma, { symbol, session, now, fetchBars }))
      return storedBars(prisma, symbol, session)
    })(),
    (async () => {
      if (!prev) return { rows: [], feed: null }
      const b = await storedBars(prisma, symbol, prev)
      if (b.feed === 'sip') return b
      await safe(() => ensureHistory(prisma, { symbol, session: prev, now, fetchBars }))
      return storedBars(prisma, symbol, prev)
    })(),
    typicalDailyRange({ symbol, session, fetchBars }).catch((err) => { console.warn('v2_typical_range_failed', String(err?.message ?? err)); return null }),
  ])
  const bars = regular(today.rows, cal)
  const prior = regular(before.rows, prevCal)
  const todayLevels = sessionLevels(bars)
  const priorLevels = sessionLevels(prior)
  return {
    symbol, session, previousSession: prev, calendar: cal, previousCalendar: prevCal,
    feed: today.feed, bars, prior,
    levels: {
      previousHigh: priorLevels?.high ?? null, previousLow: priorLevels?.low ?? null, previousClose: priorLevels?.close ?? null,
      openingRange: todayLevels?.openingRange ?? null, vwap: todayLevels?.vwap ?? [],
      vwapNow: todayLevels?.vwap?.at(-1)?.p ?? null,
      typicalRange: typical?.typicalRange ?? null, typicalSessions: typical?.typicalSessions ?? null,
      fiveDay: typical?.fiveDay ?? null, // the 5 sessions before this one (measured daily bars, SIP)
    },
    asOf: now.toISOString(),
  }
}

async function safe(fn) { try { await fn() } catch (err) { console.warn('v2_chart_history_fetch_failed', String(err?.message ?? err)) } }

/** Alpaca SIP minute bars (historical; at least 15 minutes old). */
export function alpacaBarsFetcher(env = process.env, fetchImpl = globalThis.fetch) {
  const key = env.ALPACA_MARKET_DATA_KEY || env.APCA_API_KEY_ID || env.ALPACA_API_KEY
  const secret = env.ALPACA_MARKET_DATA_SECRET || env.APCA_API_SECRET_KEY || env.ALPACA_API_SECRET
  if (!key || !secret) return null
  return async ({ symbol, start, end, timeframe = '1Min' }) => {
    const out = []
    let token = null
    do {
      const url = new URL(`https://data.alpaca.markets/v2/stocks/${encodeURIComponent(symbol)}/bars`)
      url.search = new URLSearchParams({ timeframe, start, end, feed: 'sip', adjustment: 'raw', limit: '10000', ...(token ? { page_token: token } : {}) })
      const res = await fetchImpl(url, { headers: { 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret } })
      if (!res.ok) throw new Error(`alpaca bars ${res.status}`)
      const body = await res.json()
      out.push(...(body.bars ?? []))
      token = body.next_page_token
    } while (token)
    return out
  }
}

export const BACKDROP_SYMBOLS = Object.freeze(['SPY', 'QQQ', 'IWM'])

/**
 * Market backdrop (L3): for the broad ETFs, the previous session's close and the close five sessions before,
 * from the same cached daily bars as the typical-day range. Measured history only; the client adds the live price.
 */
export async function loadBackdrop({ session, fetchBars }) {
  const rows = await Promise.all(BACKDROP_SYMBOLS.map(async (symbol) => {
    let t = null
    try { t = await typicalDailyRange({ symbol, session, fetchBars }) } catch (err) { console.warn('v2_backdrop_failed', symbol, String(err?.message ?? err)) }
    const s = t?.fiveDay?.sessions ?? []
    if (s.length < 2) return { symbol, previousClose: null, previousSession: null, fiveDayAgoClose: null, fiveDayFrom: null }
    return { symbol, previousClose: s.at(-1).c, previousSession: s.at(-1).d, fiveDayAgoClose: s[0].c, fiveDayFrom: s[0].d, fiveDayHigh: t.fiveDay.high, fiveDayLow: t.fiveDay.low }
  }))
  return { session, symbols: rows }
}
