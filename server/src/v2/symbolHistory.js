// Symbol history for the watchlist backfill (L7): one year of Alpaca SIP bars per stock (daily + 15-minute; the first
// 15-minute bar of each session is its opening range), fetched once per stock per session and cached in memory. The
// backfill reports how many past sessions a stock has. (The Idea Lab card generator that once used this history was
// removed in the 2026-12-25 cockpit lift: suggestions come only from Alpha Engine's published plan.)
import { alpacaBarsFetcher } from './chart.js'
import { alpacaAssetFetcher, alpacaAssetListFetcher, alpacaSnapshotFetcher, backfillBucket } from './symbols.js'
import { simulationSession } from '../execution/simulation/calendar.js'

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

/**
 * Feature rows for every past session with enough history: gap, first-15-minute range (both in typical-day
 * units), where the prior close sat in the prior range, the SPY regime, and the day's close-vs-open outcome.
 * `daily` = [{ d, o, h, l, c }] ascending; `first15` = { [d]: { h, l } }; `spyRegime` = { [d]: 'risk_on'|'risk_off' }.
 */
export function pastDayRows({ daily, first15, spyRegime }) {
  const rows = []
  for (let i = 21; i < daily.length; i++) {
    const day = daily[i]; const prior = daily[i - 1]; const f = first15[day.d]
    const typical = daily.slice(i - 20, i).reduce((a, b) => a + (b.h - b.l), 0) / 20
    if (!f || !(typical > 0) || !spyRegime[day.d]) continue
    const typPct = typical / prior.c
    rows.push({
      d: day.d, gapZ: ((day.o - prior.c) / prior.c) / typPct, orZ: ((f.h - f.l) / prior.c) / typPct,
      pos: (prior.c - prior.l) / Math.max(0.01, prior.h - prior.l), regime: spyRegime[day.d], outcome: (day.c - day.o) / day.o,
    })
  }
  return rows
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
