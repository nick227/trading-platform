import { randomUUID } from 'node:crypto'
import prisma from '../loaders/prisma.js'
import { engineClient } from '../clients/engine.js'
import { intradayResearchSymbols, resolveActiveUniverse } from '../services/activeSecurityUniverse.js'
import { UNIVERSE as DESK_CORE } from '../v2/feedState.js'

const INTERVAL = 5 * 60_000
const LEASE = 10 * 60_000
const JOB = 'shared-market-data'
let timer = null

export async function persistObservation(db, observation, now = new Date()) {
  const observedAt = new Date(observation.observedAt)
  if (!observation.observedAt || !Number.isFinite(+observedAt) || observedAt > now || !Number.isFinite(observation.price) || observation.price <= 0) throw new Error('missing_or_invalid_observation')
  const row = { last: observation.price, observedAt, updatedAt: observedAt, receivedAt: now, persistedAt: now,
    source: 'alpha-engine', feed: observation.feed ?? 'price_bars', priceKind: `${observation.timeframe ?? 'daily'}_close`,
    changePct: null, volume: null, bid: null, ask: null, ageMs: 0 }
  await db.$transaction(async tx => {
    await tx.liveQuote.createMany({ data: [{ ticker: observation.symbol, ...row }], skipDuplicates: true })
    await tx.liveQuote.updateMany({ where: { ticker: observation.symbol, OR: [{ observedAt: null }, { observedAt: { lt: observedAt } }] }, data: row })
  })
}

export async function runMarketDataJob({ db = prisma, engine = engineClient, now = new Date() } = {}) {
  const leaseOwner = randomUUID()
  await db.marketDataJob.createMany({ data: [{ id: JOB }], skipDuplicates: true })
  const claimed = await db.marketDataJob.updateMany({ where: { id: JOB, AND: [
    { OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
    { OR: [{ lastStartedAt: null }, { lastStartedAt: { lte: new Date(+now - INTERVAL) } }] },
  ] }, data: { leaseOwner, leaseUntil: new Date(+now + LEASE), lastStartedAt: now } })
  if (!claimed.count) return { skipped: true }
  let jobError = null
  try {
    let core
    try {
      const data = await engine.getMarketDataCore()
      if (!Array.isArray(data.symbols) || !data.symbols.length) throw new Error('empty_core_universe')
      core = data.symbols
      await db.marketDataJob.updateMany({ where: { id: JOB, leaseOwner }, data: { engineHealth: data.background ?? {} } })
    } catch (error) {
      jobError = `core: ${error.message}`
      core = (await db.marketDataCoverage.findMany({ where: { core: true, active: true } })).map(r => r.ticker)
    }
    const universe = await resolveActiveUniverse(db, core)
    const existing = new Map((await db.marketDataCoverage.findMany({ where: { active: true } })).map(r => [r.ticker, r]))
    const changed = universe.filter(row => !existing.has(row.ticker) || Object.keys(row).some(k => existing.get(row.ticker)[k] !== row[k]))
    await db.$transaction(async tx => {
      for (const row of changed) await tx.marketDataCoverage.upsert({ where: { ticker: row.ticker }, create: row, update: row })
      await tx.marketDataCoverage.updateMany({ where: { active: true, ticker: { notIn: universe.map(r => r.ticker) } }, data: { active: false } })
    }, { timeout: 30000 })
    try { await engine.syncMarketDataCoverage(universe.map(r => r.ticker), { intradaySymbols: await intradayResearchSymbols(db, { core: DESK_CORE }) }) }
    catch (error) { jobError = `coverage: ${error.message}` }
    const due = await db.marketDataCoverage.findMany({ where: { active: true, OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] }, orderBy: { ticker: 'asc' } })
    for (let i = 0; i < due.length; i += 100) {
      const renewed = await db.marketDataJob.updateMany({ where: { id: JOB, leaseOwner }, data: { leaseUntil: new Date(Date.now() + LEASE) } })
      if (!renewed.count) throw new Error('market_data_lease_lost')
      const batch = due.slice(i, i + 100)
      let observations = []; let batchError = null
      try { observations = (await engine.getMarketDataObservations(batch.map(r => r.ticker))).observations ?? [] }
      catch (error) { batchError = error.message; jobError = `observations: ${error.message}` }
      const bySymbol = new Map(observations.map(o => [o.symbol, o]))
      for (const entry of batch) {
        let observation = null
        try {
          if (batchError) throw new Error(batchError)
          observation = bySymbol.get(entry.ticker)
          if (!observation) throw new Error('missing_observation')
          await persistObservation(db, observation, now)
          await db.marketDataCoverage.update({ where: { ticker: entry.ticker }, data: {
            providerHealth: observation.ingestion ?? {},
            lastAttemptAt: now, lastSuccessAt: now, lastError: null, consecutiveFailures: 0,
            nextAttemptAt: new Date(+now + (entry.watchlists && !entry.historyRequired ? 3 * INTERVAL : INTERVAL)),
            historyThrough: observation.historyThrough ? new Date(observation.historyThrough) : null,
            historyBars: observation.historyBars ?? 0, researchAvailable: observation.researchAvailable === true,
          } })
        } catch (error) {
          jobError ??= 'one_or_more_symbols_failed'
          const failures = entry.consecutiveFailures + 1
          await db.marketDataCoverage.update({ where: { ticker: entry.ticker }, data: {
            ...(observation ? { providerHealth: observation.ingestion ?? {} } : {}),
            lastAttemptAt: now, lastError: String(error.message).slice(0, 2000), consecutiveFailures: failures,
            nextAttemptAt: new Date(+now + Math.min(3600000, INTERVAL * 2 ** Math.min(failures - 1, 4))),
          } })
        }
      }
    }
    await db.marketDataJob.updateMany({ where: { id: JOB, leaseOwner }, data: { lastError: jobError, ...(!jobError ? { lastSuccessAt: now } : {}) } })
    return { monitored: universe.length, attempted: due.length, error: jobError }
  } catch (error) {
    await db.marketDataJob.updateMany({ where: { id: JOB, leaseOwner }, data: { lastError: String(error.message).slice(0, 2000) } })
    throw error
  } finally {
    await db.marketDataJob.updateMany({ where: { id: JOB, leaseOwner }, data: { leaseUntil: null, leaseOwner: null } })
  }
}
export function startMarketDataJob() {
  if (timer) return
  const env = process.env
  const onRailway = Boolean(env.RAILWAY_ENVIRONMENT || env.RAILWAY_ENVIRONMENT_ID)
  const enabled = env.ENABLE_MARKET_DATA_SCHEDULER === 'true'
    || (onRailway && env.ENABLE_MARKET_DATA_SCHEDULER !== 'false')
  if (!enabled) return
  const tick = () => runMarketDataJob().catch(error => console.error('[marketDataJob]', error.message))
  timer = setInterval(tick, 60_000)
  timer.unref?.()
  tick()
}
export function stopMarketDataJob() { clearInterval(timer); timer = null }
