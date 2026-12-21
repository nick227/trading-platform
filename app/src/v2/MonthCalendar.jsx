import { monthTitle, shiftMonth } from './format.js'

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

export function dayDot(d) {
  if (!d.isSession) return null
  if (d.isPast || d.isToday) {
    if (d.realizedPnlCents > 0) return 'up'
    if (d.realizedPnlCents < 0) return 'down'
    if (d.ideas > 0 || d.trades > 0) return 'hollow'
    return null
  }
  return d.trades > 0 ? 'planned' : null
}

export function MonthCalendar({ month, data, error, selected, onPick, onMonth }) {
  if (!month) return <section className="panel month"><div className="panel-empty">Loading…</div></section>
  const first = new Date(`${month}-01T12:00:00Z`).getUTCDay() // 0 = Sunday
  const lead = (first + 6) % 7 // Monday-first
  const days = data?.days ?? []
  return (
    <section className="panel month" aria-label="Month">
      <div className="panel-head">
        <h2>{monthTitle(month)}</h2>
        <div className="nav">
          <button type="button" aria-label="Previous month" onClick={() => onMonth(shiftMonth(month, -1))}>‹</button>
          <button type="button" aria-label="Next month" onClick={() => onMonth(shiftMonth(month, 1))}>›</button>
        </div>
      </div>
      {error && !data && <p className="panel-empty">Couldn’t load this month.</p>}
      <div className="month-grid">
        {WEEKDAYS.map((w, i) => <div key={i} className="wd">{w}</div>)}
        {Array.from({ length: lead }, (_, i) => <div key={`l${i}`} />)}
        {days.map((d) => {
          const dot = dayDot(d)
          const cls = ['day', d.isSession ? '' : 'closed', d.isToday ? 'today' : '', d.date === selected ? 'selected' : ''].join(' ')
          const label = `${d.date}${d.isSession ? '' : ' (market closed)'}${d.earlyClose ? ' (half day)' : ''}`
          return (
            <button key={d.date} type="button" className={cls} aria-label={label} aria-current={d.date === selected ? 'date' : undefined}
              onClick={() => onPick(d.date)}>
              <span>{Number(d.date.slice(8))}</span>
              <i className={`dot ${dot ?? 'none'}`} />
            </button>
          )
        })}
      </div>
      <div className="month-legend" aria-label="Legend">
        <span><i className="dot up" /> Up</span><span><i className="dot down" /> Down</span><span><i className="dot hollow" /> Ideas only</span>
      </div>
    </section>
  )
}
