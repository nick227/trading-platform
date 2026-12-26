// L7: symbols past the 30-slot IEX stream limit are polled every 15 s with one multi-symbol snapshot request.
// Rows are written with feed 'poll', which the shared classifier never reports as LIVE (at best DELAYED).
// The latest finished minute bar is stored too, so a polled symbol's Live chart keeps filling in.
// Polled prices reach the alert loop marked delayed: they never fire a trigger on their own.

import { marketPaced } from './marketHours.js'

export const POLL_MS = 15_000
const sessionOf = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(d)

export function createSnapshotPoller({ prisma, fetchSnapshot, log = console, now = () => new Date(), setTimer = setInterval, clearTimer = clearInterval,
  onObservation = null, intervalMs = POLL_MS }) {
  let symbols = []
  let timer = null
  let running = false
  const health = { polls: 0, symbols: 0, errors: 0, lastPollAt: null, lastError: null }

  async function pollOnce() {
    if (running || !symbols.length || !fetchSnapshot) return
    running = true
    try {
      const snaps = await fetchSnapshot(symbols)
      const at = now()
      for (const symbol of symbols) {
        const s = snaps?.[symbol]
        const t = s?.latestTrade
        if (t?.p == null) continue
        const data = { feed: 'poll', lastPrice: t.p, lastObservedAt: new Date(t.t), streamConnected: true, disconnectedAt: null }
        await prisma.marketFeedState.upsert({ where: { symbol }, create: { symbol, ...data }, update: data })
        const b = s.minuteBar
        if (b?.t) {
          const ts = new Date(b.t)
          const row = { session: sessionOf(ts), open: b.o, high: b.h, low: b.l, close: b.c, volume: BigInt(Math.round(b.v ?? 0)),
            vwap: b.vw ?? null, tradeCount: b.n ?? null, receivedAt: at }
          await prisma.intradayBar.upsert({ where: { symbol_feed_ts: { symbol, feed: 'iex', ts } }, create: { symbol, feed: 'iex', ts, ...row }, update: row })
        }
        if (onObservation) {
          try { onObservation({ symbol, kind: 'trade', price: t.p, at: new Date(t.t), delayed: true }) } catch { /* alert loop logs its own */ }
        }
      }
      health.polls += 1
      health.lastPollAt = at.toISOString()
    } catch (err) {
      health.errors += 1
      health.lastError = String(err?.message ?? err).slice(0, 200)
      log.warn?.({ err: health.lastError }, 'v2_snapshot_poll_failed')
    } finally { running = false }
  }

  return {
    async setSymbols(next) {
      const drop = symbols.filter((s) => !next.includes(s))
      symbols = [...next]
      health.symbols = symbols.length
      if (drop.length) {
        // No longer polled and not streamed: let the row age out honestly (STALE, then NO_FEED).
        await prisma.marketFeedState.updateMany({ where: { symbol: { in: drop }, feed: 'poll' }, data: { streamConnected: false, disconnectedAt: now() } }).catch(() => {})
      }
    },
    // Closed market: prices don't move; poll Alpaca every 5 minutes instead of every 15 s.
    start() { if (!timer) timer = setTimer(marketPaced(() => { pollOnce() }, { now, idleEvery: 20 }), intervalMs) },
    stop() { if (timer) clearTimer(timer); timer = null },
    health: () => ({ ...health, list: [...symbols] }),
    _poll: pollOnce, // tests
  }
}
