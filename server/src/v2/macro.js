// Scheduled US macro releases (L4): what is scheduled and when, in plain labels. No predictions about what
// prices will do; the Schedule shades a short "Sit out" band at each timed release because the user chose to
// stand aside then, not because a tested rule says so.
//
// Sources (checked 2026-12-22):
//   BLS release schedules (bls.gov/schedule/news_release/{cpi,ppi,empsit}.htm): CPI, PPI and the Employment
//   Situation at 8:30 AM ET, listed through the November 2027 reference month.
//   Federal Reserve FOMC calendar (federalreserve.gov/monetarypolicy/fomccalendars.htm, updated 2026-12-09):
//   2027 meetings; * = Summary of Economic Projections. The page lists no times; the statement is customarily
//   released at 2:00 PM ET with the press conference at 2:30 PM ET. October 26–27, 2027 is labelled a
//   "Monetary Policy Strategy Meeting" and is shown without a time.
//   Options expiration: the third Friday of each month, or the trading day before it when that Friday is an
//   NYSE holiday; computed from the same XNYS calendar the rest of the desk uses.
// Coverage ends where the published schedules end. Past that the list is empty, and the UI says so.
import { simulationSession, isSimulationTradingDay } from '../execution/simulation/calendar.js'

const BLS = Object.freeze({
  nfp: ['2026-11-06', '2026-12-04', '2027-01-08', '2027-02-05', '2027-03-05', '2027-04-02', '2027-05-07', '2027-06-04', '2027-07-02', '2027-08-06', '2027-09-03', '2027-10-08', '2027-11-05', '2027-12-03'],
  cpi: ['2026-11-10', '2026-12-10', '2027-01-13', '2027-02-11', '2027-03-10', '2027-04-13', '2027-05-12', '2027-06-10', '2027-07-14', '2027-08-11', '2027-09-14', '2027-10-14', '2027-11-10', '2027-12-10'],
  ppi: ['2026-11-13', '2026-12-15', '2027-01-14', '2027-02-12', '2027-03-12', '2027-04-14', '2027-05-13', '2027-06-11', '2027-07-15', '2027-08-10', '2027-09-10', '2027-10-15', '2027-11-12', '2027-12-15'],
})
// Decision day (the meeting's second day).
const FOMC = Object.freeze([
  { date: '2026-12-09', sep: true },
  { date: '2027-01-27' }, { date: '2027-03-17', sep: true }, { date: '2027-04-28' }, { date: '2027-06-09', sep: true },
  { date: '2027-07-28' }, { date: '2027-09-15', sep: true }, { date: '2027-10-27', strategy: true }, { date: '2027-11-17', sep: true },
])
export const MACRO_COVERAGE = Object.freeze({ from: '2026-11-01', to: '2027-12-31' })

const LABEL = {
  nfp: 'Jobs report', cpi: 'Inflation report (CPI)', ppi: 'Wholesale prices (PPI)',
  fomc: 'Fed rate decision', fomc_sep: 'Fed rate decision + projections', fomc_strategy: 'Fed strategy meeting',
  opex: 'Monthly options expiration', opex_q: 'Quarterly options expiration',
}
export const MACRO_SOURCE = { nfp: 'BLS', cpi: 'BLS', ppi: 'BLS', fomc: 'Federal Reserve', opex: 'Third-Friday rule' }
export const MACRO_SOURCE_URL = {
  nfp: 'https://www.bls.gov/schedule/news_release/empsit.htm', cpi: 'https://www.bls.gov/schedule/news_release/cpi.htm',
  ppi: 'https://www.bls.gov/schedule/news_release/ppi.htm', fomc: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', opex: null,
}
const SIT_OUT_MIN = { nfp: 15, cpi: 15, ppi: 15, fomc: 60 } // the band the Schedule shades, from the release time

/** ISO time for an ET wall clock on a trading day, anchored on the calendar's 9:30 ET open (DST-safe). */
function etOn(session, hh, mm) {
  const open = simulationSession(session)?.openAt
  return open ? new Date(Date.parse(open) + ((hh * 60 + mm) - 570) * 60_000).toISOString() : null
}

function opexDate(year, month) {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  let day = 1 + ((5 - first + 7) % 7) + 14
  let d = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  while (!isSimulationTradingDay(d)) { day -= 1; d = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` }
  return d
}

let cache = null
function all() {
  if (cache) return cache
  const out = []
  for (const [kind, dates] of Object.entries(BLS)) {
    for (const date of dates) out.push({ id: `${kind}-${date}`, kind, date, label: LABEL[kind], at: etOn(date, 8, 30), allDay: false, sitOutMin: SIT_OUT_MIN[kind], source: MACRO_SOURCE[kind], sourceUrl: MACRO_SOURCE_URL[kind] })
  }
  for (const f of FOMC) {
    out.push({ id: `fomc-${f.date}`, kind: 'fomc', date: f.date, label: LABEL[f.strategy ? 'fomc_strategy' : f.sep ? 'fomc_sep' : 'fomc'],
      at: f.strategy ? null : etOn(f.date, 14, 0), allDay: Boolean(f.strategy), sitOutMin: f.strategy ? null : SIT_OUT_MIN.fomc, source: MACRO_SOURCE.fomc, sourceUrl: MACRO_SOURCE_URL.fomc,
      note: f.strategy ? null : 'Press conference 30 minutes after the statement' })
  }
  for (const [y, m] of [[2026, 11], [2026, 12], ...Array.from({ length: 12 }, (_, i) => [2027, i + 1])]) {
    const date = opexDate(y, m)
    out.push({ id: `opex-${date}`, kind: 'opex', date, label: LABEL[m % 3 === 0 ? 'opex_q' : 'opex'], at: null, allDay: true, sitOutMin: null, source: MACRO_SOURCE.opex, sourceUrl: null })
  }
  cache = out.sort((a, b) => a.date.localeCompare(b.date) || (a.at ?? '').localeCompare(b.at ?? ''))
  return cache
}

/** Releases scheduled on one session. `covered` is false outside the published schedules. */
export function macroFor(session) {
  const covered = session >= MACRO_COVERAGE.from && session <= MACRO_COVERAGE.to
  return { covered, items: all().filter((e) => e.date === session) }
}

/** The next `limit` releases on or after `session` within `days` calendar days. */
export function upcomingMacro(session, { limit = 5, days = 45 } = {}) {
  const until = new Date(Date.parse(`${session}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
  return { coveredUntil: MACRO_COVERAGE.to, items: all().filter((e) => e.date >= session && e.date <= until).slice(0, limit) }
}

/** Timed releases whose sit-out band overlaps [startIso, endIso). */
export function macroOverlaps(items, startIso, endIso) {
  const s = Date.parse(startIso); const e = Date.parse(endIso)
  if (!Number.isFinite(s) || !Number.isFinite(e)) return []
  return (items ?? []).filter((m) => m.at && Date.parse(m.at) < e && Date.parse(m.at) + m.sitOutMin * 60_000 > s)
}
