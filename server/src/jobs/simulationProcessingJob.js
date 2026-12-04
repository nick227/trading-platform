import { collectSimulationObservations } from '../execution/simulation/ingestion.js'
import { retireLegacySimulationOrders } from '../execution/simulation/legacyPending.js'
import prisma from '../loaders/prisma.js'
import { processSimulationPortfolio } from '../execution/simulation/operational.js'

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

export function startSimulationProcessingJob() {
  if (timer || process.env.ENABLE_SIMULATION_PROCESSOR === 'false') return
  const tick = async () => {
    if (running) return
    running = true
    try {
      await retireLegacySimulationOrders()
      try {
        const ingestion = await collectSimulationObservations()
        for (const error of ingestion.errors) console.error('[simulationObservations]', error)
      } catch (error) { console.error('[simulationObservations]', error.message) }
      const result = await runSimulationProcessingJob()
      for (const error of result.errors) console.error('[simulationProcessingJob]', error)
    } catch (error) { console.error('[simulationProcessingJob]', error.message) }
    finally { running = false }
  }
  timer = setInterval(tick, 60_000)
  timer.unref?.()
  void tick()
}
export function stopSimulationProcessingJob() { clearInterval(timer); timer = null }
