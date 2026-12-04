import { collectSimulationObservations } from '../execution/simulation/ingestion.js'
import { retireLegacySimulationOrders } from '../execution/simulation/legacyPending.js'
import prisma from '../loaders/prisma.js'
import { databaseSimulationTime, processSimulationPortfolio } from '../execution/simulation/operational.js'

let timer = null
let running = false

// Execution is the durable queue. No in-memory claim can lose work on restart.
// Cursor pages ensure a missing-data order cannot starve another portfolio.
export async function runSimulationProcessingJob({ db = prisma, processPortfolio = processSimulationPortfolio } = {}) {
  let cursor = null
  const summary = { portfolios: 0, orders: 0, errors: [] }
  do {
    const rows = await db.execution.findMany({
      where: { simulationContractVersion: 1, simulationClockMode: 'exchange', status: 'queued', ...(cursor ? { portfolioId: { gt: cursor } } : {}) },
      distinct: ['portfolioId'], select: { portfolioId: true }, orderBy: { portfolioId: 'asc' }, take: 100
    })
    if (!rows.length) break
    for (const row of rows) {
      try {
        const results = await processPortfolio(row.portfolioId, { db })
        summary.orders += results.length
      } catch (error) {
        summary.errors.push({ portfolioId: row.portfolioId, error: String(error.message) })
      }
      summary.portfolios++
    }
    cursor = rows.at(-1).portfolioId
  } while (true)
  return summary
}

// The scheduler and acceptance harness execute the same durable cycle.
export async function runSimulationProcessingCycle({ db = prisma, engine, now = databaseSimulationTime } = {}) {
  const retired = await retireLegacySimulationOrders({ db })
  let ingestion
  try { ingestion = await collectSimulationObservations({ db, engine, now }) }
  catch (error) { ingestion = { retained: 0, errors: [{ error: String(error.message) }] } }
  // An unavailable source must not prevent cancellation or expiration.
  const settlement = await runSimulationProcessingJob({ db,
    processPortfolio: (id, options) => processSimulationPortfolio(id, { ...options, now }) })
  return { retired, ingestion, settlement }
}

export function startSimulationProcessingJob() {
  if (timer || process.env.ENABLE_SIMULATION_PROCESSOR === 'false') return
  const tick = async () => {
    if (running) return
    running = true
    try {
      const result = await runSimulationProcessingCycle()
      for (const error of result.ingestion.errors) console.error('[simulationObservations]', error)
      for (const error of result.settlement.errors) console.error('[simulationProcessingJob]', error)
    } catch (error) { console.error('[simulationProcessingJob]', error.message) }
    finally { running = false }
  }
  timer = setInterval(tick, 60_000)
  timer.unref?.()
  void tick()
}
export function stopSimulationProcessingJob() { clearInterval(timer); timer = null }
