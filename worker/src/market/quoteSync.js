// The existing worker is the live stream writer. Replay cache entries never leave it.
import prisma from '../db/prisma.js'
import { normalizeSecurity } from '../../../server/src/services/activeSecurityUniverse.js'
import { priceCache } from './priceCache.js'

export function createQuoteSync({ db = prisma, cache = priceCache } = {}) {
  let running = null
  const persisted = new Map()
  const health = { lastSuccessfulWriteAt: null, lastError: null, lastErrorAt: null }
  const sync = async () => {
    for (const cacheTicker of cache.tickers()) {
      const ticker = normalizeSecurity(cacheTicker)
      if (!ticker) continue
      const quote = cache.get(cacheTicker)
      if (quote?.source !== 'alpaca' || !Number.isFinite(quote.observedAt) || !(quote.last > 0)) continue
      // Snapshot before awaiting: a newer tick must remain pending after this write.
      const row = {
        last: quote.last, bid: quote.bid, ask: quote.ask,
        changePct: quote.changePct ?? null, volume: quote.volume ?? null,
        observedAt: new Date(quote.observedAt), updatedAt: new Date(quote.observedAt),
        receivedAt: new Date(quote.receivedAt), persistedAt: new Date(),
        source: quote.source, feed: quote.feed, priceKind: quote.priceKind,
        ageMs: 0, // Legacy field only. Readers compute age from observedAt.
      }
      const version = quote.observedAt
      if (persisted.get(ticker) === version) continue
      try {
        await db.$transaction(async tx => {
          // Idempotent across restarts and multiple workers; older observations cannot win.
          await tx.liveQuote.createMany({ data: [{ ticker, ...row }], skipDuplicates: true })
          await tx.liveQuote.updateMany({
            where: { ticker, OR: [{ observedAt: null }, { observedAt: { lt: row.observedAt } }] },
            data: row,
          })
        })
        if (persisted.has(ticker)) persisted.delete(ticker)
        else if (persisted.size >= 1000) {
          const oldest = persisted.keys().next().value
          if (oldest !== undefined) persisted.delete(oldest)
        }
        persisted.set(ticker, version)
        health.lastSuccessfulWriteAt = new Date().toISOString()
        health.lastError = null
      } catch (error) {
        health.lastError = error.message
        health.lastErrorAt = new Date().toISOString()
        console.error('[quoteSync] persistence failed:', error.message)
      }
    }
  }
  return {
    tick() {
      if (!running) running = sync().finally(() => { running = null })
      return running
    },
    health,
  }
}
const writer = createQuoteSync()
let timer = null
export function startQuoteSync() {
  if (timer) return
  timer = setInterval(() => writer.tick().catch(console.error), 15_000)
  writer.tick().catch(console.error)
}
export async function stopQuoteSync() {
  clearInterval(timer)
  timer = null
  await writer.tick()
}
export function quoteSyncHealth() { return { ...writer.health } }
