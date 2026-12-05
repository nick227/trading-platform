import { createHash } from 'node:crypto'
import {
  DAILY_SIMULATION_MODEL_VERSION, parseSimulationTimestamp, SIMULATION_CLOCK_MODES,
  simulationPrice, SimulationContractError
} from './contract.js'
import { SIMULATION_CALENDAR_VERSION, simulationSession } from './calendar.js'

const ADJUSTMENTS = ['unadjusted', 'split_adjusted', 'split_dividend_adjusted']
const assert = (ok, message) => { if (!ok) throw new SimulationContractError(message, 'INVALID_SIMULATION_OBSERVATION') }

/**
 * Only completed daily bars. A midnight bar label is NOT an observation timestamp.
 * availableAt must be first durable receipt (exchange) or explicit modeled
 * availability (replay), never a newly invented timestamp on each read/retry.
 */
export function dailyOpeningObservation({
  symbol, session, timeframe, open, source, sourceVersion, adjustmentBasis,
  complete, observedAt, availableAt, clockMode
}) {
  assert(typeof symbol === 'string' && /^[A-Z][A-Z0-9.-]{0,19}$/.test(symbol), 'Observation requires a normalized equity symbol')
  assert(timeframe === '1d' && complete === true, 'A completed daily observation is required')
  assert(SIMULATION_CLOCK_MODES.includes(clockMode), 'Observation clock mode is required')
  assert(typeof source === 'string' && source.trim().length > 0 && source.length <= 191, 'Observation source is required')
  assert(typeof sourceVersion === 'string' && sourceVersion.trim().length > 0 && sourceVersion.length <= 191, 'Observation source version is required')
  assert(ADJUSTMENTS.includes(adjustmentBasis), 'Observation adjustment basis is required')
  const times = simulationSession(session)
  assert(times, 'Observation is not an exchange trading session')
  const observed = parseSimulationTimestamp(observedAt, 'observedAt')
  const available = parseSimulationTimestamp(availableAt, 'availableAt')
  assert(+observed >= Date.parse(times.closeAt), 'Daily observation cannot precede session completion')
  assert(available >= observed, 'Observation cannot be available before it was observed')
  const evidence = {
    modelVersion: DAILY_SIMULATION_MODEL_VERSION, calendarVersion: SIMULATION_CALENDAR_VERSION,
    symbol, session, timeframe, eventType: 'open', eventAt: times.openAt,
    price: simulationPrice(open, 'open'), complete: true, source, sourceVersion,
    adjustmentBasis, clockMode, observedAt: observed.toISOString(), availableAt: available.toISOString()
  }
  return Object.freeze({ id: `simobs_${createHash('sha256').update(JSON.stringify(evidence)).digest('hex')}`, ...evidence })
}

/** Revalidate immutable persisted evidence; corrections require a different identity. */
export function readDailyOpeningObservation(observation) {
  assert(observation && typeof observation === 'object', 'Observation is required')
  const normalized = dailyOpeningObservation({ ...observation, open: observation.price })
  assert(Object.keys(observation).length === Object.keys(normalized).length &&
    Object.keys(normalized).every(key => observation[key] === normalized[key]), 'Observation identity or evidence was changed')
  return normalized
}
