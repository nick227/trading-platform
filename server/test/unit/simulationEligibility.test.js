import { describe, expect, it } from 'vitest'
import { dailySimulationInstructions, simulationClock } from '../../src/execution/simulation/clock.js'
import { dailyOpeningObservation, readDailyOpeningObservation } from '../../src/execution/simulation/observations.js'
import { dailyObservationEligibility, evaluateDailySimulation } from '../../src/execution/simulation/eligibility.js'

const clock = (at = '2026-12-02T22:05:00Z', mode = 'exchange') => simulationClock({ mode, at })
const order = (changes = {}, instructions = {}) => ({
  id: 'order-1', ticker: 'SPY', direction: 'buy', quantity: 1, status: 'queued',
  ...dailySimulationInstructions({ clock: clock('2026-12-01T22:01:00Z'), decisionAt: '2026-12-01T22:00:00Z',
    orderType: 'market', timeInForce: 'gtc', ...instructions }), ...changes
})
const observationInput = (changes = {}) => ({
  symbol: 'SPY', session: '2026-12-02', timeframe: '1d', open: '101.123456',
  source: 'fixture', sourceVersion: 'revision-1', adjustmentBasis: 'split_dividend_adjusted',
  complete: true, observedAt: '2026-12-02T21:00:00Z', availableAt: '2026-12-02T22:00:00Z', clockMode: 'exchange', ...changes
})
const observation = changes => dailyOpeningObservation(observationInput(changes))
const evaluate = (execution = order(), observations = [], at, mode) => evaluateDailySimulation({ execution, observations, clock: clock(at, mode) })

describe('immutable completed daily observations', () => {
  it('separates event, observation and availability times with exact prices', () => {
    const obs = observation()
    expect(obs.eventAt).toBe('2026-12-02T14:30:00.000Z')
    expect(obs.observedAt).toBe('2026-12-02T21:00:00.000Z')
    expect(obs.availableAt).toBe('2026-12-02T22:00:00.000Z')
    expect(obs.price).toBe('101.123456')
    expect(readDailyOpeningObservation(JSON.parse(JSON.stringify(obs)))).toEqual(obs)
    expect(observation().id).toBe(obs.id)
    expect(observation({ sourceVersion: 'revision-2' }).id).not.toBe(obs.id)
    expect(observation({ adjustmentBasis: 'unadjusted' }).id).not.toBe(obs.id)
  })

  it.each([
    { timeframe: '1m' }, { complete: false }, { open: undefined }, { open: '0' },
    { source: '' }, { sourceVersion: '' }, { adjustmentBasis: undefined }, { clockMode: undefined },
    { session: '2026-12-05' }, { observedAt: '2026-12-02T00:00:00Z' },
    { observedAt: '2026-12-02T20:59:59Z' }, { availableAt: '2026-12-02T20:00:00Z' }
  ])('rejects incomplete or mislabeled observation %j', changes => {
    expect(() => observation(changes)).toThrow()
  })

  it.each(['price', 'eventAt', 'sourceVersion', 'modelVersion', 'calendarVersion', 'id'])('rejects changed persisted %s', key => {
    expect(() => readDailyOpeningObservation({ ...observation(), [key]: 'changed' })).toThrow()
  })

  it('does not accept an intraday range as evidence of an opening fill', () => {
    const data = observationInput({ open: undefined, close: '100', high: '110', low: '90' })
    expect(() => dailyOpeningObservation(data)).toThrow()
  })
})

describe('daily observation eligibility', () => {
  it('waits when the market is open but completed data is unavailable', () => {
    expect(evaluate(order(), [observation()], '2026-12-02T15:00:00Z')).toEqual({ kind: 'pending', reason: 'awaiting_observation' })
    expect(evaluate(order(), [], '2026-12-02T15:00:00Z')).toEqual({ kind: 'pending', reason: 'awaiting_observation' })
  })

  it('allows delayed recording only for an order accepted before its eligible opening', () => {
    const result = evaluate(order(), [observation()])
    expect(result).toMatchObject({ kind: 'fill_candidate', price: '101.123456', eventAt: '2026-12-02T14:30:00.000Z', processedAt: '2026-12-02T22:05:00.000Z' })
    expect(result.observation).toEqual(observation())
    const afterOpen = order({}, { clock: clock('2026-12-02T15:00:00Z') })
    expect(dailyObservationEligibility(afterOpen, observation(), clock()).reason).toBe('event_precedes_eligibility')
    expect(evaluate(afterOpen, [observation()]).kind).toBe('pending')
  })

  it('does not accept old prices, another symbol, replay data, or unreceived data', () => {
    const old = observation({ session: '2026-12-01', observedAt: '2026-12-01T21:00:00Z', availableAt: '2026-12-01T22:00:00Z' })
    expect(dailyObservationEligibility(order(), old, clock()).reason).toBe('event_precedes_eligibility')
    expect(dailyObservationEligibility(order(), observation({ symbol: 'AAPL' }), clock()).reason).toBe('symbol_mismatch')
    expect(dailyObservationEligibility(order(), observation({ clockMode: 'replay' }), clock()).reason).toBe('clock_mismatch')
    expect(dailyObservationEligibility(order(), observation(), clock('2026-12-02T21:59:59Z')).reason).toBe('observation_not_available')
  })

  it('rejects forged session eligibility and mixed clocks', () => {
    expect(() => evaluate(order({ simulationEligibleAt: new Date('2026-12-02T15:00:00Z') }), [observation()])).toThrow('calendar')
    expect(() => evaluate(order({ simulationEligibleSession: '2026-12-03' }), [observation()])).toThrow('calendar')
    expect(() => evaluate(order(), [observation()], undefined, 'replay')).toThrow('clock modes differ')
  })

  it('keeps legacy, terminal and uncertain outcomes out of new settlement', () => {
    expect(evaluate({ id: 'old', status: 'queued', simSession: '2026-12-01' }, [observation()])).toEqual({ kind: 'legacy' })
    for (const status of ['filled', 'cancelled', 'expired', 'refused', 'failed', 'needs_reconciliation']) {
      expect(evaluate(order({ status }), [observation()])).toEqual({ kind: 'unchanged', status })
    }
  })

  it.each([
    ['limit', 'buy', '100', '99', 'fill_candidate'], ['limit', 'buy', '100', '101', 'pending'],
    ['limit', 'sell', '100', '101', 'fill_candidate'], ['limit', 'sell', '100', '99', 'pending'],
    ['stop', 'buy', '100', '103', 'fill_candidate'], ['stop', 'buy', '100', '99', 'pending'],
    ['stop', 'sell', '100', '97', 'fill_candidate'], ['stop', 'sell', '100', '101', 'pending'],
    ['limit', 'buy', '100.000001', '100.000001', 'fill_candidate'],
    ['limit', 'buy', '100.000001', '100.000002', 'pending']
  ])('samples %s %s at the opening: level %s, open %s -> %s', (orderType, direction, level, open, kind) => {
    const execution = order({ direction }, { orderType, [orderType === 'limit' ? 'limitPrice' : 'stopPrice']: level })
    const result = evaluate(execution, [observation({ open })])
    expect(result.kind).toBe(kind)
    if (kind === 'fill_candidate') {
      expect(result.price).toBe(`${open.split('.')[0]}.${(open.split('.')[1] ?? '').padEnd(6, '0')}`)
      expect(result.triggeredAt).toBe(orderType === 'stop' ? '2026-12-02T14:30:00.000Z' : null)
    } else expect(result.reason).toBe('condition_not_met')
  })
})

describe('delayed observations, cancellation and expiry ordering', () => {
  it('honors cancellation before data receipt and lets it win a receipt-time tie', () => {
    for (const cancelRequestedAt of ['2026-12-02T15:00:00Z', '2026-12-02T22:00:00Z']) {
      expect(evaluate(order({ cancelRequestedAt }), [observation()]).kind).toBe('cancelled')
    }
    const queued = order({ cancelRequestedAt: '2026-12-02T15:00:00Z' })
    expect(evaluate(queued, [], '2026-12-02T15:00:00Z').kind).toBe('cancelled')
    expect(evaluate({ ...queued, status: 'cancelled' }, [observation()])).toEqual({ kind: 'unchanged', status: 'cancelled' })
  })

  it('recognizes a previously available eligible observation before a later cancellation, despite processor delay', () => {
    const execution = order({ cancelRequestedAt: '2026-12-02T22:01:00Z' })
    expect(evaluate(execution, [observation()], '2026-12-03T16:00:00Z').kind).toBe('fill_candidate')
    expect(evaluate(order({ cancelRequestedAt: '2026-12-03T22:00:00Z' }), [observation()]).kind).toBe('fill_candidate')
  })

  it('rejects cancellation before acceptance', () => {
    expect(() => evaluate(order({ cancelRequestedAt: '2026-12-01T21:59:00Z' }), [])).toThrow('precedes order acceptance')
  })

  it('keeps DAY pending after the session close until its fixed data cutoff', () => {
    const day = order({}, { timeInForce: 'day' })
    expect(evaluate(day, [], '2026-12-02T22:00:00Z')).toEqual({ kind: 'pending', reason: 'awaiting_data_watermark', nextEvaluationAt: '2026-12-03T14:30:00.000Z' })
    expect(evaluate(day, [observation()]).kind).toBe('fill_candidate')
    expect(evaluate(day, [], '2026-12-03T14:30:00Z')).toMatchObject({ kind: 'expired', effectiveAt: '2026-12-02T21:00:00.000Z', finalizedAt: '2026-12-03T14:30:00.000Z' })
  })

  it('never resurrects DAY or grants GTC an opening from an observation first received after the cutoff', () => {
    const late = observation({ availableAt: '2026-12-03T14:30:00Z' })
    expect(dailyObservationEligibility(order(), late, clock('2026-12-03T16:00:00Z')).reason).toBe('observation_arrived_after_cutoff')
    expect(evaluate(order({}, { timeInForce: 'day' }), [late], '2026-12-03T16:00:00Z').kind).toBe('expired')
    expect(evaluate(order(), [late], '2026-12-03T16:00:00Z').kind).toBe('pending')
    const next = observation({ session: '2026-12-03', observedAt: '2026-12-03T21:00:00Z', availableAt: '2026-12-03T22:00:00Z' })
    expect(evaluate(order(), [late, next], '2026-12-03T22:01:00Z')).toMatchObject({ kind: 'fill_candidate', eventAt: '2026-12-03T14:30:00.000Z' })
    expect(evaluate(order({}, { timeInForce: 'day' }), [next], '2026-12-03T22:01:00Z').kind).toBe('expired')
  })

  it('orders expiry and cancellation by their fixed boundaries, not processor time', () => {
    const early = order({ cancelRequestedAt: '2026-12-03T14:29:59Z' }, { timeInForce: 'day' })
    const late = order({ cancelRequestedAt: '2026-12-03T14:30:00Z' }, { timeInForce: 'day' })
    expect(evaluate(early, [], '2026-12-03T22:00:00Z').kind).toBe('cancelled')
    expect(evaluate(late, [], '2026-12-03T22:00:00Z').kind).toBe('expired')
  })

  it('does not use corrected prices to change the first observation of a session', () => {
    const limit = order({}, { orderType: 'limit', limitPrice: '100' })
    const original = observation({ open: '101' })
    const correction = observation({ open: '99', sourceVersion: 'revision-2', availableAt: '2026-12-02T22:02:00Z' })
    for (const observations of [[original, correction], [correction, original], [original, original, correction]]) {
      expect(evaluate(limit, observations)).toEqual({ kind: 'pending', reason: 'condition_not_met' })
    }
    expect(() => evaluate(limit, [original, observation({ open: '99' })])).toThrow('Conflicting first observations')
  })

  it('is invariant to observation input ordering, including conflicts in later corrections', () => {
    const original = observation({ open: '101' })
    const a = observation({ open: '99', availableAt: '2026-12-02T22:02:00Z' })
    const b = observation({ open: '98', availableAt: '2026-12-02T22:02:00Z' })
    const expected = evaluate(order(), [original])
    for (const obs of [[a, b, original], [b, original, a], [original, a, b]]) expect(evaluate(order(), obs)).toEqual(expected)
  })

  it('replays the same outcomes with an independent clock and isolated values', () => {
    const operational = evaluate(order(), [observation()])
    const replayOrder = order({}, { clock: clock('2026-12-01T22:01:00Z', 'replay') })
    const replay = evaluate(replayOrder, [observation({ clockMode: 'replay' })], undefined, 'replay')
    for (const key of ['kind', 'price', 'eventAt', 'observedAt', 'availableAt', 'processedAt', 'triggeredAt']) expect(replay[key]).toEqual(operational[key])
    expect(replay.observation.clockMode).toBe('replay')
    expect(replay.observation.id).not.toBe(operational.observation.id)
  })
})
