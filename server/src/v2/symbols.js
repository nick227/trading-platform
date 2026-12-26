// L7 ticker expansion: which symbols the desk accepts beyond the core 10, the shared (global) backfill that
// makes them usable, and the per-symbol capabilities the UI shows honestly.
//
//   core      the 10 desk tickers: morning ideas, full history, a pinned live-stream slot
//   expanded  any active NYSE / Nasdaq / NYSE Arca / NYSE American / Cboe US stock or ETF a user saves
//   ad_hoc    a valid symbol typed into + New idea without saving: daily bars and a snapshot only
//
// Backfill phases (one row per symbol in SymbolBackfillStatus, shared by every user):
//   A  daily context (synchronous on save): 30 daily bars + a latest snapshot → typical range, yesterday's levels
//   B  recent minutes (background): the last 20 sessions of 1-minute bars → Live chart history
//   C  full year (background): a year of daily + 15-minute bars → the Past Days lookup
// Every Alpaca request in B and C takes a token from one bucket shared by all users (≤ 120 a minute).
import { UNIVERSE } from './feedState.js'
import { typicalDailyRange, previousSession } from './chart.js'
import { simulationSession, simulationSessionDateAt } from '../execution/simulation/calendar.js'
import { DeskError } from './deskError.js'

export const CORE = UNIVERSE
export const SYMBOL_RE = /^[A-Z]{1,5}(\.[A-Z]{1,2})?$/
export const ALLOWED_EXCHANGES = Object.freeze(['NYSE', 'NASDAQ', 'ARCA', 'AMEX', 'BATS'])
export const DAILY_NEW_BACKFILLS = 5
export const RECENT_SESSIONS = 20
export const PAST_DAYS_MIN = 60
export const PAST_DAYS_FULL = 252
const STUCK_MS = 10 * 60_000

export class SymbolError extends DeskError {}

export const isCore = (s) => CORE.includes(s)
export const normalize = (s) => String(s ?? '').trim().toUpperCase()
const etDay = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now)

// ── Alpaca ──────────────────────────────────────────────────────────────────────────────────────────────────
function creds(env) {
  const key = env.ALPACA_MARKET_DATA_KEY || env.APCA_API_KEY_ID || env.ALPACA_API_KEY
  const secret = env.ALPACA_MARKET_DATA_SECRET || env.APCA_API_SECRET_KEY || env.ALPACA_API_SECRET
  return key && secret ? { 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret } : null
}

/** Alpaca's asset record for a symbol, or null when it doesn't exist. */
export function alpacaAssetFetcher(env = process.env, fetchImpl = globalThis.fetch) {
  const headers = creds(env)
  if (!headers) return null
  const base = env.ALPACA_MARKET_DATA_PAPER === 'false' ? 'https://api.alpaca.markets' : 'https://paper-api.alpaca.markets'
  return async (symbol) => {
    const res = await fetchImpl(`${base}/v2/assets/${encodeURIComponent(symbol)}`, { headers, signal: AbortSignal.timeout(8000) })
    if (res.status === 404) return null
    if (!res.ok) throw Object.assign(new Error(`alpaca assets ${res.status}`), { status: res.status })
    return res.json()
  }
}

/** Latest snapshots for many symbols at once (IEX): { [symbol]: { latestTrade, minuteBar, dailyBar, prevDailyBar } }. */
export function alpacaSnapshotFetcher(env = process.env, fetchImpl = globalThis.fetch) {
  const headers = creds(env)
  if (!headers) return null
  return async (symbols) => {
    const out = {}
    for (let i = 0; i < symbols.length; i += 100) {
      const url = `https://data.alpaca.markets/v2/stocks/snapshots?${new URLSearchParams({ symbols: symbols.slice(i, i + 100).join(','), feed: 'iex' })}`
      const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(8000) })
      if (!res.ok) throw Object.assign(new Error(`alpaca snapshots ${res.status}`), { status: res.status })
      Object.assign(out, await res.json())
    }
    return out
  }
}

// ── Search (cockpit lift) ───────────────────────────────────────────────────────────────────────────────────
/** Every active, tradable US stock and ETF on a listed exchange, from Alpaca's asset list. */
export function alpacaAssetListFetcher(env = process.env, fetchImpl = globalThis.fetch) {
  const headers = creds(env)
  if (!headers) return null
  const base = env.ALPACA_MARKET_DATA_PAPER === 'false' ? 'https://api.alpaca.markets' : 'https://paper-api.alpaca.markets'
  return async () => {
    const res = await fetchImpl(`${base}/v2/assets?status=active&asset_class=us_equity`, { headers, signal: AbortSignal.timeout(20_000) })
    if (!res.ok) throw Object.assign(new Error(`alpaca assets ${res.status}`), { status: res.status })
    const rows = await res.json()
    // Stocks and ETFs only: warrants, rights and units are listed too, but they aren't what a day trader means.
    return rows.filter((a) => a.tradable !== false && ALLOWED_EXCHANGES.includes(a.exchange) && SYMBOL_RE.test(a.symbol)
      && !/\b(warrants?|rights?|units?)\b/i.test(a.name ?? ''))
      .map((a) => ({ symbol: a.symbol, name: a.name ?? '', exchange: a.exchange }))
  }
}

// Names for the core desk tickers, so search reads well even with no Alpaca keys.
const CORE_NAMES = Object.freeze({
  SPY: 'SPDR S&P 500 ETF', QQQ: 'Invesco QQQ Trust', IWM: 'iShares Russell 2000 ETF', NVDA: 'NVIDIA Corporation',
  AMD: 'Advanced Micro Devices', AAPL: 'Apple Inc.', MSFT: 'Microsoft Corporation', TSLA: 'Tesla, Inc.',
  META: 'Meta Platforms', AMZN: 'Amazon.com, Inc.',
})
const ASSET_TTL_MS = 24 * 60 * 60_000
const ASSET_RETRY_MS = 60_000 // after a failed asset-list fetch, search the desk's known symbols for a minute
let assetCache = { at: 0, rows: null, pending: null, failedAt: 0 }
/** Test seam. */
export function resetAssetCache() { assetCache = { at: 0, rows: null, pending: null, failedAt: 0 } }

async function assetRows(listAssets, now) {
  if (assetCache.rows && now - assetCache.at < ASSET_TTL_MS) return assetCache.rows
  if (!listAssets) return null
  if (!assetCache.pending && now - assetCache.failedAt < ASSET_RETRY_MS) return assetCache.rows
  if (!assetCache.pending) {
    assetCache.pending = listAssets()
      .then((rows) => { assetCache = { at: Date.now(), rows, pending: null, failedAt: 0 }; return rows })
      .catch((err) => { assetCache.pending = null; assetCache.failedAt = now; throw err })
  }
  try { return await assetCache.pending } catch { return assetCache.rows }
}

function rank(row, q) {
  const sym = row.symbol; const name = (row.name ?? '').toUpperCase()
  const tie = (isCore(sym) ? -0.5 : 0) + name.length / 1000 // core desk tickers first, then shorter (plainer) names
  if (sym === q) return 0
  if (sym.startsWith(q)) return 1 + sym.length / 10 + tie
  if (name.startsWith(q)) return 3 + tie
  if (name.split(/[\s.,-]+/).some((w) => w.startsWith(q))) return 4 + tie
  return null
}

/**
 * Up to `limit` listed US stocks / ETFs matching what was typed (ticker first, then company name). Works without
 * Alpaca keys from the symbols the desk already knows.
 */
export async function searchSymbols(prisma, raw, { listAssets = null, limit = 8, now = Date.now() } = {}) {
  const q = normalize(raw).replace(/[^A-Z0-9. &-]/g, '')
  if (!q) return []
  let rows = await assetRows(listAssets, now)
  if (!rows) {
    const known = await prisma.symbolBackfillStatus.findMany({ where: { tier: { not: 'ad_hoc' } }, select: { symbol: true, exchange: true } })
    rows = [...CORE.map((symbol) => ({ symbol, name: CORE_NAMES[symbol] ?? '', exchange: null })),
      ...known.filter((k) => !isCore(k.symbol)).map((k) => ({ symbol: k.symbol, name: '', exchange: k.exchange }))]
  }
  return rows.map((r) => ({ r, score: rank(r, q) })).filter((x) => x.score != null)
    .sort((a, b) => a.score - b.score || a.r.symbol.localeCompare(b.r.symbol))
    .slice(0, limit)
    .map(({ r }) => ({ symbol: r.symbol, name: r.name || CORE_NAMES[r.symbol] || '', exchange: r.exchange, core: isCore(r.symbol) }))
}

// ── Shared rate limit ───────────────────────────────────────────────────────────────────────────────────────
/** A token bucket: `perMinute` requests a minute, refilled continuously, shared by every caller. */
export function tokenBucket({ perMinute = 120, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let tokens = perMinute
  let last = now()
  let taken = 0
  const refill = () => { const t = now(); tokens = Math.min(perMinute, tokens + ((t - last) / 60_000) * perMinute); last = t }
  return {
    async take() {
      for (;;) {
        refill()
        if (tokens >= 1) { tokens -= 1; taken += 1; return }
        await sleep(Math.ceil(((1 - tokens) / perMinute) * 60_000))
      }
    },
    stats: () => ({ taken, tokens }),
  }
}
export const backfillBucket = tokenBucket({ perMinute: 120 })

/** Retries rate-limit and server errors with exponential backoff; anything else fails at once. */
export async function withRetry(fn, { attempts = 4, baseMs = 1000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  for (let i = 0; ; i += 1) {
    try { return await fn() } catch (err) {
      const status = err?.status ?? Number(/(\d{3})/.exec(String(err?.message ?? ''))?.[1])
      const transient = status === 429 || (status >= 500 && status < 600)
      if (!transient || i >= attempts - 1) throw err
      await sleep(baseMs * 2 ** i)
    }
  }
}

// ── Validation ──────────────────────────────────────────────────────────────────────────────────────────────
/** A tradable US stock or ETF on a listed exchange, or SymbolError BAD_SYMBOL. Core and known symbols skip the lookup. */
export async function validateSymbol(prisma, raw, { fetchAsset = null } = {}) {
  const symbol = normalize(raw)
  if (!SYMBOL_RE.test(symbol)) throw new SymbolError(`“${raw}” isn’t a stock ticker`, 'BAD_SYMBOL')
  if (isCore(symbol)) return { symbol, tier: 'core', exchange: null, known: true }
  const row = await prisma.symbolBackfillStatus.findUnique({ where: { symbol } })
  if (row) return { symbol, tier: 'expanded', exchange: row.exchange, known: true, row }
  if (!fetchAsset) throw new SymbolError('Stock lookup isn’t connected', 'NO_CREDENTIALS', 503)
  let a
  try { a = await withRetry(() => fetchAsset(symbol)) } catch { throw new SymbolError('Couldn’t look that ticker up — try again', 'UPSTREAM', 502) }
  const why = !a ? 'isn’t listed'
    : a.class !== 'us_equity' ? 'isn’t a US stock or ETF'
      : !ALLOWED_EXCHANGES.includes(a.exchange) ? `trades on ${a.exchange}, not a listed US exchange`
        : a.status !== 'active' || a.tradable === false ? 'isn’t actively traded' : null
  if (why) throw new SymbolError(`${symbol} ${why}`, 'BAD_SYMBOL')
  return { symbol, tier: 'expanded', exchange: a.exchange, known: false }
}

// ── Backfill ────────────────────────────────────────────────────────────────────────────────────────────────
const queued = new Map() // symbol -> promise: one backfill per symbol, whoever asked

/**
 * A user saves a symbol that isn't core. Cached symbols cost nothing; a new one counts toward the user's 5 a day,
 * runs Phase A now and queues B and C.
 */
export async function requestBackfill(prisma, { userId, symbol: raw, now = new Date(), deps = {} }) {
  const v = await validateSymbol(prisma, raw, deps)
  if (v.tier === 'core') return null
  if (v.row?.tier === 'ad_hoc') v.known = false
  if (v.row && v.row.tier !== 'ad_hoc') {
    if (v.row.status === 'failed' || stuck(v.row, now)) startBackground(prisma, v.symbol, deps, now)
    return v.row
  }
  const day = etDay(now)
  const used = await prisma.symbolBackfillRequest.count({ where: { userId, etDay: day } })
  if (used >= DAILY_NEW_BACKFILLS) {
    throw new SymbolError(`You can add ${DAILY_NEW_BACKFILLS} new stocks a day — ${v.symbol} can be added tomorrow. Stocks someone already added don’t count.`, 'BACKFILL_DAILY_LIMIT', 429)
  }
  const data = { symbol: v.symbol, tier: 'expanded', exchange: v.exchange, status: 'warming', progressPct: 0 }
  const row = v.row ? await prisma.symbolBackfillStatus.update({ where: { symbol: v.symbol }, data }) : await prisma.symbolBackfillStatus.create({ data })
  await prisma.symbolBackfillRequest.create({ data: { userId, symbol: v.symbol, etDay: day } })
  await phaseA(prisma, v.symbol, deps, now)
  const after = await prisma.symbolBackfillStatus.update({ where: { symbol: v.symbol }, data: { progressPct: 10 } })
  startBackground(prisma, v.symbol, deps, now)
  return after ?? row
}

/**
 * + New idea with a symbol that isn't saved: validate it and run Phase A only (no history, no daily count).
 * Saving it to the watchlist later upgrades it to a full backfill.
 */
export async function adHocSymbol(prisma, { symbol: raw, now = new Date(), deps = {} }) {
  const v = await validateSymbol(prisma, raw, deps)
  if (v.known) return v
  await prisma.symbolBackfillStatus.create({ data: { symbol: v.symbol, tier: 'ad_hoc', exchange: v.exchange, status: 'ready', progressPct: 0 } })
  await phaseA(prisma, v.symbol, deps, now)
  return { ...v, tier: 'ad_hoc' }
}

/** Phase A: daily context and a latest price. Failures are logged; the background phases still run. */
export async function phaseA(prisma, symbol, { fetchBars = null, fetchSnapshot = null } = {}, now = new Date()) {
  const session = simulationSessionDateAt(now)
  try { if (fetchBars) await typicalDailyRange({ symbol, session, fetchBars }) } catch (err) { console.warn('v2_phase_a_daily_failed', symbol, String(err?.message ?? err)) }
  try {
    const snap = fetchSnapshot ? (await fetchSnapshot([symbol]))[symbol] : null
    const t = snap?.latestTrade
    if (t?.p != null) {
      const data = { feed: 'poll', lastPrice: t.p, lastObservedAt: new Date(t.t), streamConnected: false, disconnectedAt: now }
      await prisma.marketFeedState.upsert({ where: { symbol }, create: { symbol, ...data }, update: data })
    }
  } catch (err) { console.warn('v2_phase_a_snapshot_failed', symbol, String(err?.message ?? err)) }
}

function stuck(row, now) {
  return ['queued', 'warming'].includes(row.status) && now.getTime() - new Date(row.updatedAt).getTime() > STUCK_MS && !queued.has(row.symbol)
}

function startBackground(prisma, symbol, deps, now) {
  if (queued.has(symbol)) return queued.get(symbol)
  const run = runBackground(prisma, symbol, deps, now)
    .catch(async (err) => {
      console.warn('v2_backfill_failed', symbol, String(err?.message ?? err))
      await prisma.symbolBackfillStatus.update({ where: { symbol }, data: { status: 'failed', lastError: String(err?.message ?? err).slice(0, 200) } }).catch(() => {})
    })
    .finally(() => queued.delete(symbol))
  queued.set(symbol, run)
  return run
}

/** Phases B and C. `deps.loadHistory(symbol, session)` returns { daily, first15 } (the Idea Lab's year lookup). */
async function runBackground(prisma, symbol, { fetchBars = null, loadHistory = null, countSessions = null } = {}, now = new Date()) {
  if (!fetchBars) throw new Error('no market data credentials')
  await prisma.symbolBackfillStatus.update({ where: { symbol }, data: { status: 'warming', lastError: null } })
  const session = simulationSessionDateAt(now)
  // B: the last 20 sessions of 1-minute bars, stored like the chart's own history.
  let first = previousSession(session)
  let last = first
  for (let i = 1; i < RECENT_SESSIONS && first; i += 1) first = previousSession(first)
  const from = first && simulationSession(first)
  const to = last && simulationSession(last)
  if (from && to) {
    const bars = await withRetry(() => fetchBars({ symbol, start: from.openAt, end: to.closeAt }))
    if (bars.length) {
      await prisma.intradayBar.createMany({
        skipDuplicates: true,
        data: bars.map((b) => ({ symbol, feed: 'sip', ts: new Date(b.t), session: etDay(new Date(b.t)), open: b.o, high: b.h, low: b.l, close: b.c,
          volume: BigInt(Math.round(b.v ?? 0)), vwap: b.vw ?? null, tradeCount: b.n ?? null })),
      })
    }
  }
  await prisma.symbolBackfillStatus.update({ where: { symbol }, data: { progressPct: 40 } })
  // C: a year of daily + 15-minute bars for the Past Days lookup.
  const hist = loadHistory ? await withRetry(async () => {
    const h = await loadHistory(symbol, session)
    if (!h) throw Object.assign(new Error('history unavailable'), { status: 503 })
    return h
  }) : null
  const stored = hist ? (countSessions ? countSessions(hist) : Object.keys(hist.first15 ?? {}).length) : 0
  await prisma.symbolBackfillStatus.update({ where: { symbol }, data: { status: 'ready', progressPct: 100, storedSessions: stored, lastError: null } })
}

/**
 * Admin "Retry" on a failed (or stuck) backfill: back to queued and run phases B and C again through the shared
 * 120/min bucket. Returns the row, or null when the symbol has no backfill. Does not count toward any user's 5 a day.
 */
export async function retryBackfill(prisma, symbol, deps = {}, now = new Date()) {
  const s = normalize(symbol)
  const row = await prisma.symbolBackfillStatus.findUnique({ where: { symbol: s } })
  if (!row) return null
  if (row.status !== 'failed' && !stuck(row, now)) return { row, retried: false }
  const next = await prisma.symbolBackfillStatus.update({ where: { symbol: s }, data: { status: 'queued', lastError: null } })
  startBackground(prisma, s, deps, now)
  return { row: next, retried: true }
}

/** Test hook: wait for a symbol's background phases. */
export const backfillDone = (symbol) => queued.get(symbol) ?? Promise.resolve()

// ── Capabilities ────────────────────────────────────────────────────────────────────────────────────────────
export function pastDaysStatus(storedSessions) {
  if (storedSessions >= PAST_DAYS_FULL) return 'full'
  if (storedSessions >= PAST_DAYS_MIN) return 'partial'
  return 'unavailable'
}

/** What the desk can do for one symbol, worded by the UI. `watchIndex` is its place in the user's list (0-based). */
export function capabilities(symbol, { row = null, feedRow = null, watchIndex = null } = {}) {
  const core = isCore(symbol)
  const tier = core ? 'core' : row?.tier === 'expanded' ? 'expanded' : 'ad_hoc'
  const loading = !core && row && ['queued', 'warming'].includes(row.status)
  const stored = core ? PAST_DAYS_FULL : row?.storedSessions ?? 0
  const slot = feedRow?.feed === 'iex' && feedRow.streamConnected ? 'streaming' : feedRow?.feed === 'poll' && feedRow.streamConnected ? 'polling' : 'none'
  return {
    symbol, tier, morningIdeas: core, priceLevels: core || Boolean(row && row.status !== 'failed'),
    pastDaysStatus: core ? 'full' : loading ? 'unavailable' : pastDaysStatus(stored), pastDaysSessions: stored,
    pastDaysProgressPct: core ? 100 : row?.progressPct ?? 0, backfill: core ? 'ready' : row?.status ?? 'none', lastError: row?.lastError ?? null,
    liveFeedSlot: slot, earningsChecked: core, radar: watchIndex != null && watchIndex >= 10,
  }
}

/** Capabilities for a list of symbols in one read. */
export async function capabilitiesFor(prisma, symbols, { now = new Date(), deps = null } = {}) {
  const others = symbols.filter((s) => !isCore(s))
  const [rows, feeds] = await Promise.all([
    others.length ? prisma.symbolBackfillStatus.findMany({ where: { symbol: { in: others } } }) : [],
    prisma.marketFeedState.findMany({ where: { symbol: { in: symbols } } }),
  ])
  const byRow = new Map(rows.map((r) => [r.symbol, r]))
  const byFeed = new Map(feeds.map((r) => [r.symbol, r]))
  if (deps) for (const r of rows) if (stuck(r, now)) startBackground(prisma, r.symbol, deps, now)
  return symbols.map((s, i) => capabilities(s, { row: byRow.get(s) ?? null, feedRow: byFeed.get(s) ?? null, watchIndex: i }))
}

/** Is this symbol known to the desk (core, or validated and not failed)? Charts and news accept only these. */
export async function knownSymbol(prisma, symbol) {
  if (isCore(symbol)) return true
  if (!SYMBOL_RE.test(symbol)) return false
  const row = await prisma.symbolBackfillStatus.findUnique({ where: { symbol } })
  return Boolean(row)
}

const viewed = new Map() // symbol -> ms of the last lastViewedAt write
/** Live opened this symbol: the stream allocator's second priority. Written at most every 30 s per symbol. */
export async function markViewed(prisma, symbol, now = new Date()) {
  if (isCore(symbol)) return
  const last = viewed.get(symbol) ?? 0
  if (now.getTime() - last < 30_000) return
  viewed.set(symbol, now.getTime())
  await prisma.symbolBackfillStatus.updateMany({ where: { symbol }, data: { lastViewedAt: now } }).catch(() => {})
}
