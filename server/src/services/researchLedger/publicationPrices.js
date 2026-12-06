/**
 * Price context for a publication: the symbol's daily closes from about three months before the
 * finding was published to today (at most a year after), from Alpha Engine's canonical bars. It
 * lets a reader see what the analyst saw and what happened next. Public findings only.
 */
import prisma from '../../loaders/prisma.js'
import { engineClient } from '../../clients/engine.js'
import { readDailyCloses } from '../ai/evidence/alphaEngineEvidenceGateway.js'
import { visibleHandles } from './publications.js'
import { BoundedCache } from '../../utils/boundedCache.js'

const LISTED = ['published', 'corrected', 'retracted']
const addDays = (s, n) => { const d = new Date(`${s}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const TTL_MS = 30 * 60 * 1000
const cache = new BoundedCache({ maxSize: 500, defaultTtlMs: TTL_MS })

export async function publicationPrices(id, { prismaClient = prisma, engine = engineClient, today = new Date().toISOString().slice(0, 10), now = Date.now } = {}) {
  const entry = await prismaClient.researchLedgerEntry.findFirst({ where: { id: String(id ?? ''), ownerKind: 'platform_agent', kind: 'finding', status: { in: LISTED } } })
  if (!entry || !(await visibleHandles(prismaClient)).has(entry.ownerId)) return null
  if (!entry.symbol) return { symbol: null, published: entry.openedSession, closes: [] }
  const key = `${entry.id}:${today}`
  cache.now = now
  const hit = cache.get(key)
  if (hit !== undefined) return hit
  const end = [today, addDays(entry.openedSession, 365)].sort()[0]
  const read = await readDailyCloses(engine, entry.symbol, { start: addDays(entry.openedSession, -92), end })
  const closes = read.closes ?? []
  const at = closes.findIndex(c => c.session >= entry.openedSession)
  const value = {
    symbol: entry.symbol, published: entry.openedSession, closes,
    since: at >= 0 ? { session: closes[at].session, close: closes[at].close, last: closes.at(-1), change: closes.at(-1).close / closes[at].close - 1, sessions: closes.length - 1 - at } : null,
    sourceRef: read.sourceRef ?? null
  }
  if (read.status !== 'unavailable') cache.set(key, value, TTL_MS)
  return value
}
