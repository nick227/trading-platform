import { useState } from 'react'
import { monthTitle, shiftMonth } from './format.js'
import { dayDot, processDot, dayLabel } from './monthDots.js'

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

export function MonthCalendar({ month, data, error, selected, onPick, onMonth, defaultMode = 'process' }) {
  const [picked, setMode] = useState(null) // this visit's toggle; otherwise the Settings default
  const mode = picked ?? defaultMode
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
          const dot = mode === 'pnl' ? dayDot(d) : processDot(d)
          const cls = ['day', d.isSession ? '' : 'closed', d.isToday ? 'today' : '', d.date === selected ? 'selected' : ''].join(' ')
          const label = dayLabel(d, mode)
          return (
            <button key={d.date} type="button" className={cls} aria-label={label} title={label} aria-current={d.date === selected ? 'date' : undefined}
              onClick={() => onPick(d.date)}>
              <span>{Number(d.date.slice(8))}</span>
              <i className={`dot ${dot ?? 'none'}`} />
            </button>
          )
        })}
      </div>
      <div className="dot-mode" role="group" aria-label="Calendar dots">
        {[['process', 'Process'], ['pnl', 'P&L']].map(([k, t]) => (
          <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}>{t}</button>
        ))}
      </div>
      <div className="month-legend" aria-label="Legend">
        {mode === 'pnl'
          ? <><span><i className="dot up" /> Up</span><span><i className="dot down" /> Down</span><span><i className="dot hollow" /> Ideas only</span></>
          : <><span><i className="dot p-clean" /> Clean</span><span><i className="dot p-slip" /> Minor slip</span><span><i className="dot p-break" /> Rule break</span><span><i className="dot p-wait" /> Waited</span></>}
      </div>
    </section>
  )
}
