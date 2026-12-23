import { useRef, useState } from 'react'
import { monthTitle, shiftMonth } from './format.js'
import { dayDot, processDot, dayLabel } from './monthDots.js'

const WEEKDAYS = [['M', 'Monday'], ['T', 'Tuesday'], ['W', 'Wednesday'], ['T', 'Thursday'], ['F', 'Friday'], ['S', 'Saturday'], ['S', 'Sunday']]

export function MonthCalendar({ month, data, error, selected, onPick, onMonth, defaultMode = 'process', headerAction = null }) {
  const [picked, setMode] = useState(null) // this visit's toggle; otherwise the Settings default
  const gridRef = useRef(null)
  const mode = picked ?? defaultMode
  if (!month) return <section className="panel month"><div className="panel-empty">Loading…</div></section>
  const first = new Date(`${month}-01T12:00:00Z`).getUTCDay() // 0 = Sunday
  const lead = (first + 6) % 7 // Monday-first
  const days = data?.days ?? []
  const hasGradedDays = days.some((d) => (d.processState && !['inactive', 'future_planned'].includes(d.processState)) || d.realizedPnlCents != null || d.trades > 0)
  const focusIdx = Math.max(0, days.findIndex((d) => d.date === selected))
  const onDayKeyDown = (e, idx) => {
    if (!days.length) return
    let next = null
    const col = (lead + idx) % 7
    if (e.key === 'ArrowRight') next = Math.min(days.length - 1, idx + 1)
    else if (e.key === 'ArrowLeft') next = Math.max(0, idx - 1)
    else if (e.key === 'ArrowDown') next = Math.min(days.length - 1, idx + 7)
    else if (e.key === 'ArrowUp') next = Math.max(0, idx - 7)
    else if (e.key === 'Home') next = Math.max(0, idx - col)
    else if (e.key === 'End') next = Math.min(days.length - 1, idx + (6 - col))
    if (next == null || next === idx) return
    e.preventDefault()
    gridRef.current?.querySelectorAll?.('button.day')?.[next]?.focus?.()
  }
  return (
    <section className="panel month" aria-label="Month">
      <div className="panel-head">
        <h2>{monthTitle(month)}</h2>
        <div className="nav">
          <button type="button" aria-label="Previous month" onClick={() => onMonth(shiftMonth(month, -1))}>‹</button>
          <button type="button" aria-label="Next month" onClick={() => onMonth(shiftMonth(month, 1))}>›</button>
          {headerAction}
        </div>
      </div>
      {error && !data && <p className="panel-empty">Couldn’t load this month.</p>}
      <div className="month-grid" ref={gridRef}>
        {WEEKDAYS.map(([w, full], i) => <div key={i} className="wd"><abbr title={full}>{w}</abbr></div>)}
        {Array.from({ length: lead }, (_, i) => <div key={`l${i}`} />)}
        {days.map((d, idx) => {
          const dot = mode === 'pnl' ? dayDot(d) : processDot(d)
          const cls = ['day', d.isSession ? '' : 'closed', d.isToday ? 'today' : '', d.date === selected ? 'selected' : ''].join(' ')
          const label = dayLabel(d, mode)
          return (
            <button key={d.date} type="button" className={cls} aria-label={label} title={label} aria-current={d.date === selected ? 'date' : undefined}
              tabIndex={idx === focusIdx ? 0 : -1}
              onKeyDown={(e) => onDayKeyDown(e, idx)}
              onClick={() => onPick(d.date)}>
              <span>{Number(d.date.slice(8))}</span>
              <i className={`dot ${dot ?? 'none'}`} aria-hidden="true" />
            </button>
          )
        })}
      </div>
      {hasGradedDays && (
        <>
          <div className="dot-mode" role="group" aria-label="Calendar dots">
            {[['process', 'Discipline'], ['pnl', 'P&L']].map(([k, t]) => (
              <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}>{t}</button>
            ))}
          </div>
          <div className="month-legend" aria-label="Legend">
            {mode === 'pnl'
              ? <><span><i className="dot up" /> Up</span><span><i className="dot down" /> Down</span><span><i className="dot hollow" /> Ideas only</span></>
              : <><span><i className="dot p-clean" /> Clean</span><span><i className="dot p-slip" /> Minor slip</span><span><i className="dot p-break" /> Rule break</span><span><i className="dot p-wait" /> Skipped</span></>}
          </div>
        </>
      )}
    </section>
  )
}
