/**
 * Persisted v1.2 daily simulation contract. Pure: no DB, network or host-clock reads.
 * This module does not opt existing producers into the new execution model.
 */
export const SIMULATION_CONTRACT_VERSION = 1
export const DAILY_SIMULATION_MODEL_VERSION = 'daily_session_v1'
export const SIMULATION_ORDER_TYPES = Object.freeze(['market', 'limit', 'stop'])
export const SIMULATION_CLOCK_MODES = Object.freeze(['exchange', 'replay'])
export const SIMULATION_TIME_IN_FORCE = Object.freeze(['day', 'gtc'])

// Execution.status remains the single persisted lifecycle state. User-facing names
// are deliberately mapped; there is no second, independently mutable status column.
export const SIMULATION_LIFECYCLE = Object.freeze({
  queued: 'pending',
  processing: 'processing',
  filled: 'filled',
  refused: 'rejected',
  cancelled: 'cancelled',
  expired: 'expired',
  needs_reconciliation: 'needs_reconciliation',
  failed: 'failed'
})

export const SIMULATION_TERMINAL_STATUSES = Object.freeze(['filled', 'refused', 'cancelled', 'expired', 'failed'])
export const SIMULATION_PENDING_REASONS = Object.freeze([
  'awaiting_session', 'market_closed', 'awaiting_observation',
  'condition_not_met', 'awaiting_data_watermark'
])

const TRANSITIONS = Object.freeze({
  queued: ['processing', 'refused', 'cancelled', 'expired'],
  processing: ['queued', 'filled', 'refused', 'cancelled', 'expired', 'needs_reconciliation', 'failed'],
  // Reconciliation resolves an existing attempt; it never silently resubmits.
  needs_reconciliation: ['filled', 'refused', 'cancelled', 'expired', 'failed']
})

export class SimulationContractError extends Error {
  constructor(message, code = 'INVALID_SIMULATION_CONTRACT') {
    super(message)
    this.name = 'SimulationContractError'
    this.code = code
  }
}

function requireValue(condition, message) {
  if (!condition) throw new SimulationContractError(message)
}

function timestamp(value, field) {
  requireValue(value instanceof Date || (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)), `${field} requires an explicit timezone`)
  if (typeof value === 'string') sessionDate(value.slice(0, 10))
  const result = new Date(value)
  requireValue(Number.isFinite(result.getTime()), `${field} is invalid`)
  return result
}

function sessionDate(value) {
  requireValue(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value), 'eligibleSession is required')
  const date = new Date(`${value}T00:00:00Z`)
  requireValue(Number.isFinite(+date) && date.toISOString().slice(0, 10) === value, 'eligibleSession is invalid')
  return value
}

// Do not silently round a user's limit or stop. The persisted precision is exact.
function price(value, field) {
  const raw = typeof value === 'number' || typeof value === 'string' || (value && typeof value.toFixed === 'function')
    ? String(value) : ''
  requireValue(/^\d{1,14}(?:\.\d{1,6})?$/.test(raw) && Number(raw) > 0, `${field} requires a positive decimal with at most six decimal places`)
  const [whole, fraction = ''] = raw.split('.')
  return `${BigInt(whole)}.${fraction.padEnd(6, '0')}`
}

const INSTRUCTION_KEYS = new Set([
  'modelVersion', 'clockMode', 'orderType', 'timeInForce', 'limitPrice', 'stopPrice',
  'decisionAt', 'acceptedAt', 'eligibleAt', 'eligibleSession', 'expiresAt'
])

/** Called by trusted admission code after MR2 resolves exchange eligibility. */
export function buildSimulationInstructions(input) {
  requireValue(input && typeof input === 'object' && !Array.isArray(input), 'Instructions are required')
  requireValue(Object.keys(input).every(key => INSTRUCTION_KEYS.has(key)), 'Unknown simulation instruction')
  const {
    modelVersion = DAILY_SIMULATION_MODEL_VERSION, clockMode, orderType, timeInForce,
    limitPrice = null, stopPrice = null, expiresAt = null
  } = input
  requireValue(modelVersion === DAILY_SIMULATION_MODEL_VERSION, 'Unsupported simulation model version')
  requireValue(SIMULATION_CLOCK_MODES.includes(clockMode), 'Unsupported simulation clock')
  requireValue(SIMULATION_ORDER_TYPES.includes(orderType), 'Unsupported simulation order type')
  requireValue(SIMULATION_TIME_IN_FORCE.includes(timeInForce), 'Unsupported simulation time in force')
  requireValue(orderType === 'limit' ? limitPrice != null && stopPrice == null : limitPrice == null, 'Limit price does not match order type')
  requireValue(orderType === 'stop' ? stopPrice != null && limitPrice == null : stopPrice == null, 'Stop price does not match order type')

  const decision = timestamp(input.decisionAt, 'decisionAt')
  const accepted = timestamp(input.acceptedAt, 'acceptedAt')
  const eligible = timestamp(input.eligibleAt, 'eligibleAt')
  requireValue(decision <= accepted, 'Decision cannot follow acceptance')
  requireValue(eligible > accepted, 'Execution eligibility must follow acceptance')
  const expiry = expiresAt == null ? null : timestamp(expiresAt, 'expiresAt')
  requireValue(timeInForce === 'day' ? expiry != null && expiry > eligible : expiry == null, 'DAY requires expiry after eligibility; GTC has no expiry')

  return {
    simulationContractVersion: SIMULATION_CONTRACT_VERSION,
    simulationModelVersion: modelVersion,
    simulationClockMode: clockMode,
    simulationOrderType: orderType,
    simulationTimeInForce: timeInForce,
    simulationLimitPrice: limitPrice == null ? null : price(limitPrice, 'limitPrice'),
    simulationStopPrice: stopPrice == null ? null : price(stopPrice, 'stopPrice'),
    simulationDecisionAt: decision,
    simulationAcceptedAt: accepted,
    simulationEligibleAt: eligible,
    simulationEligibleSession: sessionDate(input.eligibleSession),
    simulationExpiresAt: expiry
  }
}

/** NULL stays legacy. Never guess a model from simSession, sourceId or audit JSON. */
export function readSimulationInstructions(execution) {
  if (execution?.simulationContractVersion == null) {
    // Partial metadata is corruption, not permission to fall back to legacy fills.
    requireValue(!execution || !Object.keys(execution).some(key => key.startsWith('simulation') && execution[key] != null), 'Unversioned execution has simulation contract fields')
    return null
  }
  if (execution.simulationContractVersion !== SIMULATION_CONTRACT_VERSION) {
    throw new SimulationContractError('Unsupported simulation contract version', 'UNSUPPORTED_SIMULATION_VERSION')
  }
  requireValue(execution.simulationModelVersion != null, 'Versioned execution requires an explicit model version')
  return buildSimulationInstructions({
    modelVersion: execution.simulationModelVersion,
    clockMode: execution.simulationClockMode,
    orderType: execution.simulationOrderType,
    timeInForce: execution.simulationTimeInForce,
    limitPrice: execution.simulationLimitPrice,
    stopPrice: execution.simulationStopPrice,
    decisionAt: execution.simulationDecisionAt,
    acceptedAt: execution.simulationAcceptedAt,
    eligibleAt: execution.simulationEligibleAt,
    eligibleSession: execution.simulationEligibleSession,
    expiresAt: execution.simulationExpiresAt
  })
}

export function simulationLifecycleState(execution) {
  if (!readSimulationInstructions(execution)) return null
  requireValue(Object.hasOwn(SIMULATION_LIFECYCLE, execution.status), 'Unsupported simulated lifecycle state')
  return SIMULATION_LIFECYCLE[execution.status]
}

/** State validation only; MR3 must enforce claim ownership and CAS in the DB. */
export function assertSimulationTransition(execution, nextStatus) {
  requireValue(readSimulationInstructions(execution) != null, 'Legacy execution cannot enter the versioned lifecycle')
  requireValue(Object.hasOwn(TRANSITIONS, execution.status) && TRANSITIONS[execution.status].includes(nextStatus), `Invalid simulation transition: ${execution.status} -> ${nextStatus}`)
}

// Reused by calendar and observation validation; none reads the process clock.
export { timestamp as parseSimulationTimestamp, sessionDate as parseSimulationSession, price as simulationPrice }
