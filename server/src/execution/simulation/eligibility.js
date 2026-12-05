import { toMicros } from '../../domain/money.js'
import {
  parseSimulationTimestamp, readSimulationInstructions, SIMULATION_TERMINAL_STATUSES,
  SimulationContractError
} from './contract.js'
import { nextSimulationOpeningAfter, simulationObservationDeadline } from './calendar.js'
import { simulationClock, simulationClockState } from './clock.js'
import { readDailyOpeningObservation } from './observations.js'

function checkedOrder(execution, clock) {
  const contract = readSimulationInstructions(execution)
  if (!contract) throw new SimulationContractError('Legacy order has no v1 simulation eligibility')
  if (contract.simulationClockMode !== clock.mode) throw new SimulationContractError('Order and clock modes differ')
  const first = nextSimulationOpeningAfter(contract.simulationAcceptedAt)
  if (+contract.simulationEligibleAt !== Date.parse(first.openAt) || contract.simulationEligibleSession !== first.session ||
      (contract.simulationTimeInForce === 'day' && +contract.simulationExpiresAt !== Date.parse(first.closeAt))) {
    throw new SimulationContractError('Order eligibility does not match its versioned exchange calendar')
  }
  if (!['buy', 'sell'].includes(execution.direction)) throw new SimulationContractError('Order direction is invalid')
  return contract
}

export function dailyObservationEligibility(execution, observation, clock) {
  const current = simulationClock(clock)
  const contract = checkedOrder(execution, current)
  const obs = readDailyOpeningObservation(observation)
  const pending = reason => ({ eligible: false, reason })
  if (obs.symbol !== execution.ticker) return pending('symbol_mismatch')
  if (obs.clockMode !== current.mode) return pending('clock_mismatch')
  if (Date.parse(obs.eventAt) < +contract.simulationEligibleAt) return pending('event_precedes_eligibility')
  if (contract.simulationExpiresAt && Date.parse(obs.eventAt) >= +contract.simulationExpiresAt) return pending('event_after_expiry')
  if (obs.availableAt >= simulationObservationDeadline(obs.session)) return pending('observation_arrived_after_cutoff')
  if (obs.availableAt > current.at) return pending('observation_not_available')
  return { eligible: true, observation: obs }
}

function conditionMet(order, price) {
  const value = toMicros(price)
  const buy = order.direction === 'buy'
  if (order.simulationOrderType === 'limit') {
    const limit = toMicros(order.simulationLimitPrice)
    return buy ? value <= limit : value >= limit
  }
  if (order.simulationOrderType === 'stop') {
    const stop = toMicros(order.simulationStopPrice)
    return buy ? value >= stop : value <= stop
  }
  return true
}

/**
 * Deterministic outcome proposal, never a fill writer. MR3 must atomically check
 * resources/claim/cancellation again before committing this outcome.
 * Only opening prices are sampled; high/low/close never imply intraday fills.
 */
export function evaluateDailySimulation({ execution, clock, observations = [] }) {
  if (execution?.simulationContractVersion == null) {
    readSimulationInstructions(execution) // detect corrupt partial version metadata
    return { kind: 'legacy' }
  }
  const current = simulationClock(clock)
  const contract = checkedOrder(execution, current)
  if (SIMULATION_TERMINAL_STATUSES.includes(execution.status) || execution.status === 'needs_reconciliation') {
    return { kind: 'unchanged', status: execution.status }
  }
  if (!['queued', 'processing'].includes(execution.status)) throw new SimulationContractError('Order is not pending in the simulation lifecycle')
  if (!Array.isArray(observations)) throw new SimulationContractError('Observation collection is required')
  const cancelAt = execution.cancelRequestedAt == null ? null : parseSimulationTimestamp(execution.cancelRequestedAt, 'cancelRequestedAt')
  if (cancelAt && cancelAt < contract.simulationAcceptedAt) throw new SimulationContractError('Cancellation precedes order acceptance')
  const cancellationDue = cancelAt && +cancelAt <= Date.parse(current.at)
  const expiryFinalAt = contract.simulationExpiresAt ? simulationObservationDeadline(contract.simulationEligibleSession) : null

  // Pin the first received snapshot per event. Later corrections cannot turn a
  // previously nonmarketable limit into a retrospective fill. Input order is irrelevant.
  const grouped = new Map()
  for (const raw of observations) {
    const obs = readDailyOpeningObservation(raw)
    if (obs.symbol !== execution.ticker || obs.clockMode !== current.mode) continue
    const group = grouped.get(obs.eventAt) ?? []
    group.push(obs)
    grouped.set(obs.eventAt, group)
  }
  const canonical = []
  for (const group of grouped.values()) {
    group.sort((a, b) => a.availableAt.localeCompare(b.availableAt) || a.id.localeCompare(b.id))
    const first = group[0]
    if (group.some(obs => obs.availableAt === first.availableAt && obs.id !== first.id)) {
      throw new SimulationContractError('Conflicting first observations for the same event', 'CONFLICTING_SIMULATION_OBSERVATIONS')
    }
    canonical.push(first)
  }

  let evaluatedCondition = false
  for (const obs of canonical.sort((a, b) => a.eventAt.localeCompare(b.eventAt))) {
    const eligibility = dailyObservationEligibility(execution, obs, current)
    if (!eligibility.eligible) continue
    // Cancellation wins ties and any observation not durably available before
    // the request. A delayed processor cannot overturn a finalized cancellation.
    if (cancellationDue && Date.parse(obs.availableAt) >= +cancelAt) continue
    evaluatedCondition = true
    if (!conditionMet(contractWithSide(contract, execution), obs.price)) continue
    return {
      kind: 'fill_candidate', price: obs.price, eventAt: obs.eventAt,
      observedAt: obs.observedAt, availableAt: obs.availableAt,
      processedAt: current.at, observation: obs,
      triggeredAt: contract.simulationOrderType === 'stop' ? obs.eventAt : null
    }
  }

  // Expiry wins if it finalized before the cancellation request. Neither outcome
  // depends on when this function was called or the arrival order of job retries.
  if (expiryFinalAt && current.at >= expiryFinalAt && (!cancellationDue || Date.parse(expiryFinalAt) <= +cancelAt)) {
    return { kind: 'expired', effectiveAt: contract.simulationExpiresAt.toISOString(), finalizedAt: expiryFinalAt, processedAt: current.at }
  }
  if (cancellationDue) return { kind: 'cancelled', effectiveAt: cancelAt.toISOString(), processedAt: current.at }
  if (+contract.simulationEligibleAt > Date.parse(current.at)) return { kind: 'pending', reason: 'awaiting_session' }
  if (contract.simulationExpiresAt && +contract.simulationExpiresAt <= Date.parse(current.at)) {
    return { kind: 'pending', reason: 'awaiting_data_watermark', nextEvaluationAt: expiryFinalAt }
  }
  if (evaluatedCondition) return { kind: 'pending', reason: 'condition_not_met' }
  return { kind: 'pending', reason: simulationClockState(current).isOpen ? 'awaiting_observation' : 'market_closed' }
}

function contractWithSide(contract, execution) {
  return { ...contract, direction: execution.direction }
}
