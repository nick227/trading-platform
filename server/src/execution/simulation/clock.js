import {
  buildSimulationInstructions, parseSimulationTimestamp, SIMULATION_CLOCK_MODES, SimulationContractError
} from './contract.js'
import { nextSimulationOpeningAfter, simulationSession, simulationSessionDateAt } from './calendar.js'

/** A value, not a timer. The operational adapter supplies now; replay supplies its own time. */
export function simulationClock({ mode, at }) {
  if (!SIMULATION_CLOCK_MODES.includes(mode)) throw new SimulationContractError('Unsupported simulation clock')
  return Object.freeze({ mode, at: parseSimulationTimestamp(at, 'clock').toISOString() })
}

export function advanceReplayClock(clock, at) {
  const current = simulationClock(clock)
  if (current.mode !== 'replay') throw new SimulationContractError('Only a replay clock can be advanced')
  const next = simulationClock({ mode: 'replay', at })
  if (next.at < current.at) throw new SimulationContractError('Replay clock cannot move backwards')
  return next
}

export function simulationClockState(clock) {
  const current = simulationClock(clock)
  const session = simulationSession(simulationSessionDateAt(current.at))
  return Object.freeze({
    ...current, session,
    isOpen: Boolean(session && current.at >= session.openAt && current.at < session.closeAt)
  })
}

/** Trusted admission computes eligibility; callers cannot supply their own past session. */
export function dailySimulationInstructions({ clock, decisionAt, orderType, timeInForce, limitPrice, stopPrice }) {
  const current = simulationClock(clock)
  const next = nextSimulationOpeningAfter(current.at)
  // Resolve the data-finalization horizon now too. At the calendar boundary fail
  // admission rather than create an order the processor cannot finalize.
  nextSimulationOpeningAfter(next.openAt)
  return buildSimulationInstructions({
    clockMode: current.mode, decisionAt, acceptedAt: current.at,
    orderType, timeInForce, limitPrice, stopPrice,
    eligibleAt: next.openAt, eligibleSession: next.session,
    expiresAt: timeInForce === 'day' ? next.closeAt : null
  })
}
