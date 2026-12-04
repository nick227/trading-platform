import { afterAll } from 'vitest'
import { simulationSession } from '../../src/execution/simulation/calendar.js'
import { retainSimulationObservation, processSimulationPortfolio } from '../../src/execution/simulation/operational.js'

const receipts = new Map()
afterAll(async () => {
  for (const [db, ids] of receipts) await db.simulationObservation.deleteMany({ where: { id: { in: [...ids] } } })
  receipts.clear()
})

/** Test driver: explicit completed opening evidence, then the real processor. */
export async function settleDailySimulation(db, order, open) {
  const session = simulationSession(order.simulationEligibleSession)
  const observedAt = new Date(session.closeAt)
  const availableAt = new Date(+observedAt + 60000)
  const evidence = await retainSimulationObservation({ symbol: order.ticker, session: session.session, timeframe: '1d', open: String(open),
    complete: true, observedAt, source: 'test_fixture', sourceVersion: 'v1', adjustmentBasis: 'unadjusted' },
  { db, now: async () => availableAt })
  if (!receipts.has(db)) receipts.set(db, new Set())
  receipts.get(db).add(evidence.id)
  await processSimulationPortfolio(order.portfolioId, { db, now: async () => new Date(+availableAt + 60000) })
  return db.execution.findUnique({ where: { id: order.id } })
}
