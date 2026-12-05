import { toMicros, mulMicros, microsToDollars } from '../../domain/money.js'
import { dailySimulationInstructions, simulationClock, advanceReplayClock } from './clock.js'
import { dailyOpeningObservation } from './observations.js'
import { evaluateDailySimulation } from './eligibility.js'
import { DAILY_SIMULATION_MODEL_VERSION } from './contract.js'

/** Isolated value-only book. No database, provider, callbacks or operational IDs. */
export function createDailyReplayBook({ at, startingCash }) {
  let clock = simulationClock({ mode: 'replay', at })
  let cash = toMicros(startingCash)
  if (cash < 0n) throw new Error('replay_cash_must_be_nonnegative')
  const orders = new Map(), observations = new Map(), positions = new Map()
  const pending = () => [...orders.values()].filter(o => o.status === 'queued')
  const reservedCash = except => pending().filter(o => o.id !== except && o.direction === 'buy')
    .reduce((sum, o) => sum + mulMicros(toMicros(o.quantity), toMicros(o.price)), 0n)
  const reservedShares = (ticker, except) => pending().filter(o => o.id !== except && o.ticker === ticker && o.direction === 'sell')
    .reduce((sum, o) => sum + toMicros(o.quantity), 0n)
  const snapshot = () => structuredClone({ hypothetical: true, modelVersion: DAILY_SIMULATION_MODEL_VERSION, clock,
    cash: microsToDollars(cash), positions: Object.fromEntries([...positions].map(([t, q]) => [t, microsToDollars(q)])), orders: [...orders.values()] })
  return Object.freeze({
    snapshot,
    submit({ id, ticker, direction, quantity, price, orderType = 'market', timeInForce = 'day', limitPrice, stopPrice }) {
      if (!id || orders.has(id)) throw new Error('replay_order_id_must_be_unique')
      if (!ticker || !['buy', 'sell'].includes(direction) || toMicros(quantity) <= 0n || toMicros(price) <= 0n) throw new Error('invalid_replay_order')
      const contract = dailySimulationInstructions({ clock, decisionAt: clock.at, orderType, timeInForce, limitPrice, stopPrice })
      const row = { id, ticker, direction, quantity, price, ...contract, status: 'queued' }
      if (direction === 'buy' && mulMicros(toMicros(quantity), toMicros(price)) > cash - reservedCash()) {
        row.status = 'refused'; row.cancelReason = 'insufficient_unreserved_portfolio_cash'
      } else if (direction === 'sell' && toMicros(quantity) > (positions.get(ticker) ?? 0n) - reservedShares(ticker)) {
        row.status = 'refused'; row.cancelReason = 'sell_exceeds_unreserved_attributable_lots'
      }
      orders.set(id, row)
      return structuredClone(row)
    },
    observe(bar) {
      // Frozen research input must explicitly declare provenance and modeled availability.
      const observation = dailyOpeningObservation({ ...bar, clockMode: 'replay' })
      if (observation.availableAt !== clock.at) throw new Error('replay_observation_requires_its_receipt_clock')
      const key = `${observation.symbol}:${observation.session}`
      const first = observations.get(key)
      if (first && observation.availableAt < first.availableAt) throw new Error('replay_observations_must_arrive_chronologically')
      if (!first) observations.set(key, observation)
      return structuredClone(first ?? observation)
    },
    cancel(id) {
      const row = orders.get(id)
      if (!row) throw new Error('replay_order_not_found')
      if (row.status === 'queued' && !row.cancelRequestedAt) row.cancelRequestedAt = new Date(clock.at)
      return structuredClone(row)
    },
    advance(at) {
      clock = advanceReplayClock(clock, at)
      const proposals = pending().map(row => ({ row, result: evaluateDailySimulation({ execution: row, clock, observations: [...observations.values()] }) }))
      const eventTime = result => result.availableAt ?? result.finalizedAt ?? result.effectiveAt ?? clock.at
      proposals.sort((a, b) => eventTime(a.result).localeCompare(eventTime(b.result)) || +a.row.simulationAcceptedAt - +b.row.simulationAcceptedAt || a.row.id.localeCompare(b.row.id))
      for (const { row, result } of proposals) {
        if (result.kind === 'pending') { row.simulationPendingReason = result.reason; continue }
        if (result.kind === 'fill_candidate') {
          const qty = toMicros(row.quantity), gross = mulMicros(qty, toMicros(result.price))
          const held = positions.get(row.ticker) ?? 0n
          const refusal = row.direction === 'buy'
            ? gross > cash - reservedCash(row.id) ? 'insufficient_funds_at_execution' : null
            : qty > held - reservedShares(row.ticker, row.id) ? 'insufficient_owned_shares_at_execution' : null
          Object.assign(row, { simulationEventAt: new Date(result.eventAt), simulationObservedAt: new Date(result.observedAt),
            simulationAvailableAt: new Date(result.availableAt), simulationObservationId: result.observation.id,
            simulationObservation: result.observation, simulationTriggeredAt: result.triggeredAt ? new Date(result.triggeredAt) : null,
            simulationProcessedAt: new Date(clock.at) })
          if (refusal) { row.status = 'refused'; row.refusalReason = refusal; continue }
          cash += row.direction === 'buy' ? -gross : gross
          positions.set(row.ticker, held + (row.direction === 'buy' ? qty : -qty))
          Object.assign(row, { status: 'filled', filledQuantity: row.quantity, filledPrice: Number(result.price),
            filledAt: new Date(clock.at), simulationEventAt: new Date(result.eventAt), simulationObservationId: result.observation.id,
            simulationObservedAt: new Date(result.observedAt), simulationProcessedAt: new Date(clock.at) })
        } else if (['cancelled', 'expired'].includes(result.kind)) {
          row.status = result.kind; row.simulationProcessedAt = new Date(clock.at)
        }
      }
      return snapshot()
    }
  })
}
