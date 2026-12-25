// The calendar while Partner is wide: the selected day's week, Mon–Fri, still clickable, and one obvious way back
// to the month. Replaces the old one-line "Calendar" strip, which hid where you were.
import { shiftDay } from './format.js'

function weekOf(session) {
  if (!session) return []
  const dow = new Date(`${session}T12:00:00Z`).getUTCDay() // 0 Sun … 6 Sat
  const monday = shiftDay(session, dow === 0 ? 1 : dow === 6 ? 2 : 1 - dow)
  return [0, 1, 2, 3, 4].map((i) => shiftDay(monday, i))
}

const label = (d, opts) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' })

export function WeekStrip({ session, today, onPick, onShowMonth }) {
  const days = weekOf(session)
  return (
    <section className="panel week-strip" aria-label="This week">
      <div className="week-strip-head">
        <span className="muted small">{session ? label(session, { month: 'long', year: 'numeric' }) : ''}</span>
        <button type="button" className="link-btn small" onClick={onShowMonth} title="Show the month (Esc)">Show month</button>
      </div>
      <div className="week-strip-days" role="group" aria-label="Pick a day">
        {days.map((d) => (
          <button key={d} type="button" aria-pressed={d === session}
            className={`week-day${d === session ? ' on' : ''}${d === today ? ' today' : ''}`} onClick={() => onPick(d)}>
            <span className="week-day-name">{label(d, { weekday: 'short' })}</span>
            <span className="week-day-num">{label(d, { day: 'numeric' })}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
