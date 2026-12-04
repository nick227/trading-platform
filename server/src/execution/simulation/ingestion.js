import { DAILY_SIMULATION_MODEL_VERSION } from './contract.js'
import prisma from '../../loaders/prisma.js'
import { engineClient } from '../../clients/engine.js'
import { simulationSession, simulationSessionDateAt, SIMULATION_CALENDAR_VERSION } from './calendar.js'
import { databaseSimulationTime, retainSimulationObservation } from './operational.js'

export function latestCompletedSimulationSession(at) {
  let day = new Date(`${simulationSessionDateAt(at)}T00:00:00Z`)
  for (let n = 0; n < 10; n++) {
    const session = simulationSession(day.toISOString().slice(0, 10))
    if (session && Date.parse(session.closeAt) <= +new Date(at)) return session.session
    day = new Date(+day - 86400000)
  }
  throw new Error('completed_session_unavailable')
}

/** No completion/adjustment metadata means no executable observation. */
export function engineSimulationObservation(response, { symbol, session }) {
  if ((response?.symbol ?? response?.ticker) !== symbol || response?.session !== session) throw new Error('simulation_session_observation_mismatch')
  if (response.modelVersion !== DAILY_SIMULATION_MODEL_VERSION || response.calendarVersion !== SIMULATION_CALENDAR_VERSION) throw new Error('simulation_observation_contract_mismatch')
  return { symbol, session, timeframe: response.timeframe, open: response.open, complete: response.complete,
    source: response.source, sourceVersion: response.sourceVersion, adjustmentBasis: response.adjustmentBasis,
    observedAt: response.observedAt }
}

export async function collectSimulationObservations({ db = prisma, engine = engineClient, now = databaseSimulationTime } = {}) {
  const at = await now(db)
  const session = latestCompletedSimulationSession(at)
  const pending = await db.execution.findMany({ where: { simulationContractVersion: 1, simulationClockMode: 'exchange',
    status: 'queued', simulationEligibleSession: { lte: session } }, distinct: ['ticker'], select: { ticker: true } })
  const summary = { retained: 0, errors: [] }
  for (const { ticker: symbol } of pending) {
    try {
      const existing = await db.simulationObservation.findUnique({ where: { symbol_session_modelVersion: { symbol, session, modelVersion: 'daily_session_v1' } } })
      if (existing) continue
      const response = await engine.getSimulationObservation(symbol, session)
      await retainSimulationObservation(engineSimulationObservation(response, { symbol, session }), { db, now })
      summary.retained++
    } catch (error) { summary.errors.push({ symbol, session, error: String(error.message) }) }
  }
  return summary
}
