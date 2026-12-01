import prisma from '../db/prisma.js'
import { subscribe, unsubscribe, ensureConnected } from './dataStream.js'
let timer = null
let previous = new Set()
let pending = false
export async function refreshUniverseSubscriptions() {
  if (pending) return
  pending = true
  try {
    const rows = await prisma.marketDataCoverage.findMany({ where: { active: true }, select: { ticker: true } })
    const next = new Set(rows.map(row => row.ticker.replaceAll('-', '.')))
    subscribe([...next].filter(t => !previous.has(t)), 'universe')
    unsubscribe([...previous].filter(t => !next.has(t)), 'universe')
    previous = next
    ensureConnected()
  } catch (error) { console.error('[marketUniverse]', error.message) }
  finally { pending = false }
}
export function startUniverseSubscriptions() {
  if (timer) return
  refreshUniverseSubscriptions()
  timer = setInterval(refreshUniverseSubscriptions, 60_000)
}
export function stopUniverseSubscriptions() { clearInterval(timer); timer = null }
