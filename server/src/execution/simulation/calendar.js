import { getNyseHolidays, getNyseEarlyCloses } from '../../utils/marketCalendar.js'
import { parseSimulationSession, parseSimulationTimestamp, SimulationContractError } from './contract.js'

// Versioned US equity core-session calendar. Do not silently extend its reviewed
// range or revise it for old orders. A new calendar requires a new model version.
export const SIMULATION_CALENDAR_VERSION = 'xnys_2020_2028_v1'
const FIRST_YEAR = 2020
const LAST_YEAR = 2028
const EXTRA_CLOSURES = new Set(['2025-01-09'])
const DAY_MS = 86_400_000
const eastern = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
})

function parts(at) {
  return Object.fromEntries(eastern.formatToParts(at).filter(p => p.type !== 'literal').map(p => [p.type, p.value]))
}

export function simulationSessionDateAt(at) {
  const p = parts(parseSimulationTimestamp(at, 'clock'))
  return `${p.year}-${p.month}-${p.day}`
}

function checkedSession(session) {
  parseSimulationSession(session)
  const year = Number(session.slice(0, 4))
  if (year < FIRST_YEAR || year > LAST_YEAR) {
    throw new SimulationContractError('Session is outside the reviewed simulation calendar (2020–2028)', 'UNSUPPORTED_SIMULATION_CALENDAR')
  }
  return year
}

export function isSimulationTradingDay(session) {
  const year = checkedSession(session)
  const day = new Date(`${session}T12:00:00Z`).getUTCDay()
  if (day === 0 || day === 6 || EXTRA_CLOSURES.has(session)) return false
  const holidays = getNyseHolidays(year)
  // The legacy helper applies Juneteenth to every year. NYSE first observed it
  // in 2022. Correct only this versioned calendar; preserve old replay semantics.
  if (year < 2022) {
    const june19 = new Date(Date.UTC(year, 5, 19))
    const observed = new Date(+june19 + (june19.getUTCDay() === 6 ? -DAY_MS : june19.getUTCDay() === 0 ? DAY_MS : 0))
    holidays.delete(observed.toISOString().slice(0, 10))
  }
  return !holidays.has(session)
}

// Resolve an Eastern wall time with an explicit zone, never the host timezone or
// fixed UTC opening hours. Market events are outside DST's ambiguous night hours.
function easternTime(session, hour, minute = 0) {
  const target = Date.parse(`${session}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`)
  let at = target
  for (let i = 0; i < 3; i++) {
    const p = parts(new Date(at))
    const rendered = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`)
    if (rendered === target) return new Date(at)
    at += target - rendered
  }
  throw new SimulationContractError('Could not resolve exchange event time')
}

const sessionCache = new Map()

export function simulationSession(session) {
  if (sessionCache.has(session)) return sessionCache.get(session)
  const year = checkedSession(session)
  if (!isSimulationTradingDay(session)) {
    if (sessionCache.size < 4096) sessionCache.set(session, null)
    return null
  }
  const earlyClose = getNyseEarlyCloses(year).has(session)
  const value = Object.freeze({
    calendarVersion: SIMULATION_CALENDAR_VERSION, session, earlyClose,
    openAt: easternTime(session, 9, 30).toISOString(),
    closeAt: easternTime(session, earlyClose ? 13 : 16).toISOString()
  })
  if (sessionCache.size < 4096) sessionCache.set(session, value)
  return value
}

export function nextSimulationOpeningAfter(at) {
  const accepted = parseSimulationTimestamp(at, 'acceptedAt')
  let session = simulationSessionDateAt(accepted)
  for (let i = 0; i < 16; i++) {
    const current = simulationSession(session)
    if (current && Date.parse(current.openAt) > +accepted) return current
    session = new Date(Date.parse(`${session}T12:00:00Z`) + DAY_MS).toISOString().slice(0, 10)
  }
  throw new SimulationContractError('No eligible opening in the calendar search window')
}

/** Daily observations must arrive before the next actual exchange opening. */
export function simulationObservationDeadline(session) {
  const current = simulationSession(session)
  if (!current) throw new SimulationContractError('Observation requires an exchange session')
  return nextSimulationOpeningAfter(current.openAt).openAt
}
