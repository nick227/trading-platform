import { afterEach, describe, expect, it, vi } from 'vitest'
import { getNyseHolidays, isExchangeTradingDay } from '../../src/utils/marketCalendar.js'
import {
  isSimulationTradingDay, nextSimulationOpeningAfter, simulationObservationDeadline,
  simulationSession, simulationSessionDateAt
} from '../../src/execution/simulation/calendar.js'
import { advanceReplayClock, dailySimulationInstructions, simulationClock, simulationClockState } from '../../src/execution/simulation/clock.js'

afterEach(() => vi.useRealTimers())

describe('versioned US equity session calendar', () => {
  // Published NYSE calendars, not generated expected values.
  it.each([
    [2026, ['01-01', '01-19', '02-16', '04-03', '05-25', '06-19', '07-03', '09-07', '11-26', '12-25']],
    [2027, ['01-01', '01-18', '02-15', '03-26', '05-31', '06-18', '07-05', '09-06', '11-25', '12-24']],
    [2028, ['01-17', '02-21', '04-14', '05-29', '06-19', '07-04', '09-04', '11-23', '12-25']]
  ])('matches every weekday holiday in the published %s calendar', (year, expected) => {
    const actual = []
    for (let day = Date.parse(`${year}-01-01T12:00:00Z`); day < Date.parse(`${year + 1}-01-01T12:00:00Z`); day += 86400000) {
      const d = new Date(day)
      if (![0, 6].includes(d.getUTCDay()) && !isSimulationTradingDay(d.toISOString().slice(0, 10))) actual.push(d.toISOString().slice(5, 10))
    }
    expect(actual).toEqual(expected)
  })

  it.each([
    ['2026-03-06', '2026-03-06T14:30:00.000Z', '2026-03-06T21:00:00.000Z'],
    ['2026-03-09', '2026-03-09T13:30:00.000Z', '2026-03-09T20:00:00.000Z'],
    ['2026-10-30', '2026-10-30T13:30:00.000Z', '2026-10-30T20:00:00.000Z'],
    ['2026-11-02', '2026-11-02T14:30:00.000Z', '2026-11-02T21:00:00.000Z'],
    ['2026-11-27', '2026-11-27T14:30:00.000Z', '2026-11-27T18:00:00.000Z'],
    ['2026-12-24', '2026-12-24T14:30:00.000Z', '2026-12-24T18:00:00.000Z'],
    ['2028-07-03', '2028-07-03T13:30:00.000Z', '2028-07-03T17:00:00.000Z']
  ])('resolves actual UTC boundaries for %s', (session, openAt, closeAt) => {
    expect(simulationSession(session)).toMatchObject({ session, openAt, closeAt })
  })

  it('preserves legacy calendars while handling historical exceptions in the new model', () => {
    expect(getNyseHolidays(2021).has('2021-06-18')).toBe(true)
    expect(isSimulationTradingDay('2020-06-19')).toBe(true)
    expect(isSimulationTradingDay('2021-06-18')).toBe(true)
    expect(isSimulationTradingDay('2022-06-20')).toBe(false)
    expect(isExchangeTradingDay('2025-01-09')).toBe(true)
    expect(simulationSession('2025-01-09')).toBeNull()
    expect(isSimulationTradingDay('2021-12-31')).toBe(true)
    expect(isSimulationTradingDay('2027-12-31')).toBe(true)
  })

  it.each([
    ['2026-11-25T22:00:00Z', '2026-11-27'],
    ['2026-11-27T19:00:00Z', '2026-11-30'],
    ['2026-11-28T12:00:00Z', '2026-11-30'],
    ['2026-12-24T19:00:00Z', '2026-12-28'],
    ['2025-01-08T22:00:00Z', '2025-01-10'],
    ['2026-03-06T22:00:00Z', '2026-03-09']
  ])('finds the next permitted opening after %s', (at, session) => {
    expect(nextSimulationOpeningAfter(at).session).toBe(session)
  })

  it('never grants an opening at or before acceptance, including exact ties', () => {
    expect(nextSimulationOpeningAfter('2026-12-02T14:29:59.999Z').session).toBe('2026-12-02')
    expect(nextSimulationOpeningAfter('2026-12-02T14:30:00Z').session).toBe('2026-12-03')
    expect(nextSimulationOpeningAfter('2026-12-02T15:00:00Z').session).toBe('2026-12-03')
    expect(simulationObservationDeadline('2026-11-27')).toBe('2026-11-30T14:30:00.000Z')
  })

  it('handles Eastern dates around midnight and refuses unknown calendar coverage', () => {
    expect(simulationSessionDateAt('2026-12-03T02:00:00Z')).toBe('2026-12-02')
    for (const session of ['2019-12-31', '2029-01-01', '2026-02-30', 'bad']) {
      expect(() => simulationSession(session)).toThrow()
    }
    expect(() => simulationObservationDeadline('2026-12-05')).toThrow()
    expect(() => dailySimulationInstructions({ clock: simulationClock({ mode: 'exchange', at: '2028-12-28T22:00:00Z' }),
      decisionAt: '2028-12-28T21:00:00Z', orderType: 'market', timeInForce: 'day' })).toThrow('outside the reviewed')
  })
})

describe('exchange and replay clocks', () => {
  it('is independent of host time and never mutates an earlier replay clock', () => {
    vi.useFakeTimers().setSystemTime(new Date('2045-01-01T00:00:00Z'))
    const clock = simulationClock({ mode: 'replay', at: '2020-03-06T21:00:00Z' })
    const next = advanceReplayClock(clock, '2020-03-09T13:30:00Z')
    expect(clock.at).toBe('2020-03-06T21:00:00.000Z')
    expect(simulationClockState(next).isOpen).toBe(true)
    expect(() => advanceReplayClock(next, clock.at)).toThrow('backwards')
    expect(() => advanceReplayClock(simulationClock({ mode: 'exchange', at: clock.at }), next.at)).toThrow('Only a replay')
  })

  it.each([
    ['2026-12-02T14:29:59Z', false], ['2026-12-02T14:30:00Z', true],
    ['2026-12-02T20:59:59Z', true], ['2026-12-02T21:00:00Z', false],
    ['2026-11-27T18:00:00Z', false], ['2026-12-05T16:00:00Z', false], ['2026-12-25T16:00:00Z', false]
  ])('reports real session eligibility at %s', (at, isOpen) => {
    expect(simulationClockState(simulationClock({ mode: 'exchange', at })).isOpen).toBe(isOpen)
  })

  it('persists next-session timing and DAY expiry from the calendar', () => {
    const result = dailySimulationInstructions({
      clock: simulationClock({ mode: 'exchange', at: '2026-11-25T22:00:01Z' }),
      decisionAt: '2026-11-25T22:00:00Z', orderType: 'limit', limitPrice: '100.123456', timeInForce: 'day'
    })
    expect(result.simulationEligibleAt.toISOString()).toBe('2026-11-27T14:30:00.000Z')
    expect(result.simulationExpiresAt.toISOString()).toBe('2026-11-27T18:00:00.000Z')
    expect(result.simulationEligibleSession).toBe('2026-11-27')
    expect(result.simulationLimitPrice).toBe('100.123456')
  })

  it('requires an injected explicit clock', () => {
    for (const input of [{ mode: 'exchange' }, { at: '2026-12-01T22:00:00Z' }, { mode: 'replay', at: '2026-12-01T22:00:00' }]) {
      expect(() => simulationClock(input)).toThrow()
    }
  })
})
