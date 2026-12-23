// v2 live feed: Alpaca IEX websocket for the day-trading universe (blueprint §3).
//
// Deliberately separate from market/dataStream.js and priceCache: legacy bots read priceCache, and
// they must never react to live prices while they run in daily simulation. This module only writes
// two v2 tables:
//   MarketFeedState  latest trade and latest bid/ask per symbol + connection state (one write/s/symbol, trade and
//                    quote together). Quotes set bid/ask/quoteObservedAt only: lastObservedAt stays the trade time,
//                    so display LIVE/DELAYED and the alert loop mean exactly what they meant before quotes.
//   IntradayBar      each 1-minute bar (and Alpaca's late corrections, `updatedBars`)
// Enabled with V2_LIVE_FEED_ENABLED=true; independent of WORKER_ORDER_PROCESSING.
// Free plan: one stream connection per account and 30 symbols on IEX.

import { UNIVERSE } from '../../../server/src/v2/feedState.js'

export const STREAM_URL = process.env.V2_LIVE_FEED_URL ?? 'wss://stream.data.alpaca.markets/v2/iex'
const STATE_WRITE_MS = 1_000
const MAX_BACKOFF_MS = 60_000
const sessionOf = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(d)

export function isEnabled(env = process.env) {
  return String(env.V2_LIVE_FEED_ENABLED ?? '').trim().toLowerCase() === 'true'
}

/**
 * @param {object} deps
 * @param {import('@prisma/client').PrismaClient} deps.prisma
 * @param {{apiKey: string, apiSecret: string}} deps.credentials
 * @param {typeof WebSocket} [deps.WebSocketImpl]
 * @param {{info: Function, warn: Function, error: Function}} [deps.log]
 */
export function createIexStream({ prisma, credentials, WebSocketImpl = globalThis.WebSocket, log = console,
  symbols = UNIVERSE, url = STREAM_URL, now = () => new Date(), setTimer = setTimeout, clearTimer = clearTimeout, onObservation = null }) {
  if (!WebSocketImpl) throw new Error('v2 live feed needs a global WebSocket (Node 22+)')
  const health = { connected: false, authenticated: false, lastMessageAt: null, lastError: null, reconnects: 0,
    trades: 0, quotes: 0, bars: 0, writeErrors: 0 }
  let current = new Set(symbols) // L7: changes as the allocator moves symbols in and out of the 30 slots
  const pending = new Map()   // symbol -> { trade?, quote? } not yet written
  const lastWrite = new Map() // symbol -> ms
  let socket = null
  let stopped = false
  let backoff = 1_000
  let reconnectTimer = null
  let flushTimer = null

  const recordError = (where, err) => {
    health.writeErrors += 1
    health.lastError = `${where}: ${String(err?.message ?? err).slice(0, 200)}`
    log.error({ err: String(err?.message ?? err), where }, 'v2_live_feed_write_failed')
  }

  async function writeConnection(connected) {
    const at = now()
    try {
      await prisma.marketFeedState.updateMany({
        where: { symbol: { in: [...current] } },
        data: connected ? { streamConnected: true, disconnectedAt: null } : { streamConnected: false, disconnectedAt: at },
      })
    } catch (err) { recordError('connection', err) }
  }

  async function flushTrade(symbol) {
    const p = pending.get(symbol)
    if (!p) return
    pending.delete(symbol)
    lastWrite.set(symbol, now().getTime())
    const data = { feed: 'iex', streamConnected: true, disconnectedAt: null }
    if (p.trade) Object.assign(data, { lastPrice: p.trade.price, lastObservedAt: p.trade.at })
    if (p.quote) Object.assign(data, { bid: p.quote.bid, ask: p.quote.ask, quoteObservedAt: p.quote.at })
    try {
      await prisma.marketFeedState.upsert({ where: { symbol }, create: { symbol, ...data }, update: data })
    } catch (err) { recordError(p.trade ? 'trade' : 'quote', err) }
  }

  async function queue(symbol, part, value) {
    // One mutable slot per symbol (flushTrade removes it before its write), not a new object per message.
    const slot = pending.get(symbol)
    if (slot) slot[part] = value
    else pending.set(symbol, { [part]: value })
    const last = lastWrite.get(symbol) ?? 0
    if (now().getTime() - last >= STATE_WRITE_MS) await flushTrade(symbol)
    else scheduleFlush()
  }

  function scheduleFlush() {
    if (flushTimer) return
    flushTimer = setTimer(async () => {
      flushTimer = null
      await Promise.all([...pending.keys()].map(flushTrade))
    }, STATE_WRITE_MS)
  }

  function observe(obs) {
    if (!onObservation) return
    try { onObservation(obs) } catch (err) { log.error({ err: String(err?.message ?? err) }, 'v2_observation_handler_failed') }
  }

  async function onTrade(m) {
    if (!current.has(m.S)) return // unsubscribed a moment ago
    health.trades += 1
    const at = new Date(m.t)
    observe({ symbol: m.S, kind: 'trade', price: m.p, at })
    await queue(m.S, 'trade', { price: m.p, at })
  }

  // Top of book for SHADOW / execution gates (spread cap, no-chase limit). Not an observation: alerts stay on trades.
  // A one-sided or empty book (price 0) is stored as missing, so the gate refuses QUOTE_INCOMPLETE rather than
  // reading a zero as a price.
  async function onQuote(m) {
    if (!current.has(m.S)) return
    health.quotes += 1
    const bid = Number(m.bp) > 0 ? Number(m.bp) : null
    const ask = Number(m.ap) > 0 ? Number(m.ap) : null
    await queue(m.S, 'quote', { bid, ask, at: new Date(m.t) })
  }

  async function onBar(m) {
    health.bars += 1
    const ts = new Date(m.t)
    if (m.T === 'b') observe({ symbol: m.S, kind: 'bar', close: m.c, at: new Date(ts.getTime() + 60_000) })
    const row = { session: sessionOf(ts), open: m.o, high: m.h, low: m.l, close: m.c, volume: BigInt(Math.round(m.v ?? 0)),
      vwap: m.vw ?? null, tradeCount: m.n ?? null, receivedAt: now() }
    try {
      await prisma.intradayBar.upsert({
        where: { symbol_feed_ts: { symbol: m.S, feed: 'iex', ts } },
        create: { symbol: m.S, feed: 'iex', ts, ...row },
        update: row,
      })
    } catch (err) { recordError('bar', err) }
  }

  async function handle(raw) {
    let msgs
    try { msgs = JSON.parse(typeof raw === 'string' ? raw : String(raw)) } catch { return }
    health.lastMessageAt = now().toISOString()
    for (const m of Array.isArray(msgs) ? msgs : [msgs]) {
      switch (m.T) {
        case 'success':
          if (m.msg === 'authenticated') {
            health.authenticated = true
            backoff = 1_000
            socket.send(JSON.stringify({ action: 'subscribe', trades: [...current], quotes: [...current], bars: [...current], updatedBars: [...current] }))
          }
          break
        case 'subscription':
          log.info({ trades: m.trades?.length ?? 0, quotes: m.quotes?.length ?? 0, bars: m.bars?.length ?? 0 }, 'v2_live_feed_subscribed')
          await writeConnection(true)
          break
        case 'error':
          health.lastError = `alpaca ${m.code}: ${m.msg}`
          log.error({ code: m.code, msg: m.msg }, 'v2_live_feed_alpaca_error')
          break
        case 't': await onTrade(m); break
        case 'q': await onQuote(m); break
        case 'b': case 'u': await onBar(m); break
        default: break
      }
    }
  }

  function connect() {
    if (stopped) return
    socket = new WebSocketImpl(url)
    socket.onopen = () => {
      health.connected = true
      socket.send(JSON.stringify({ action: 'auth', key: credentials.apiKey, secret: credentials.apiSecret }))
    }
    socket.onmessage = (ev) => { handle(ev.data).catch((err) => recordError('message', err)) }
    socket.onerror = (ev) => { health.lastError = String(ev?.message ?? 'socket error') }
    socket.onclose = () => {
      const wasUp = health.connected
      health.connected = false
      health.authenticated = false
      if (wasUp) writeConnection(false)
      if (stopped) return
      health.reconnects += 1
      log.warn({ inMs: backoff }, 'v2_live_feed_reconnecting')
      reconnectTimer = setTimer(connect, backoff)
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS)
    }
  }

  return {
    start() { stopped = false; connect() },
    async stop() {
      stopped = true
      if (reconnectTimer) clearTimer(reconnectTimer)
      if (flushTimer) clearTimer(flushTimer)
      await Promise.all([...pending.keys()].map(flushTrade))
      try { socket?.close() } catch { /* already closed */ }
      await writeConnection(false)
    },
    /** L7: move to a new set of streamed symbols without reconnecting. Dropped ones are marked disconnected. */
    async setSymbols(next) {
      const want = new Set(next)
      const add = [...want].filter((s) => !current.has(s))
      const drop = [...current].filter((s) => !want.has(s))
      if (!add.length && !drop.length) return { add, drop }
      current = want
      if (socket && health.authenticated) {
        if (drop.length) socket.send(JSON.stringify({ action: 'unsubscribe', trades: drop, quotes: drop, bars: drop, updatedBars: drop }))
        if (add.length) socket.send(JSON.stringify({ action: 'subscribe', trades: add, quotes: add, bars: add, updatedBars: add }))
      }
      for (const s of drop) pending.delete(s)
      if (drop.length) {
        try {
          await prisma.marketFeedState.updateMany({ where: { symbol: { in: drop }, feed: 'iex' }, data: { streamConnected: false, disconnectedAt: now() } })
        } catch (err) { recordError('drop', err) }
      }
      log.info({ add, drop, total: current.size }, 'v2_live_feed_resubscribed')
      return { add, drop }
    },
    health: () => ({ ...health, symbols: [...current], url }),
    _handle: handle, // tests
  }
}
