import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { buildBlocks } from './blocks.js'
import { ctMinutes, longDate, minutesLabel, shiftDay, GRID_START_MIN, GRID_END_MIN, SESSION_START_MIN } from './format.js'

const SPAN = GRID_END_MIN - GRID_START_MIN
const PPM = { hour: 1.8, min: 5 }
const CARD_PX = 50
const IDEA_PX = 66
const COMPACT_PX = 32

function useNow(ms = 15_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t) }, [ms])
  return now
}

function ClockIcon() {
  return (
    <svg className="rule-icon" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 4.5V8l2.5 1.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

export function DayGrid({ session, day, loading, error, zoom, symbol, selectedId, onSelect, onShift }) {
  const scrollRef = useRef(null)
  const [fit, setFit] = useState(1)
  const now = useNow()
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return undefined
    const measure = () => setFit(Math.max(0.5, (el.clientHeight - 16) / SPAN))
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const ppm = zoom === 'day' ? fit : PPM[zoom]
  const y = (min) => (min - GRID_START_MIN) * ppm

  const compact = zoom === 'day'
  const cardPx = (b) => (compact ? COMPACT_PX : b.detail ? IDEA_PX : CARD_PX)
  const { blocks, rule } = buildBlocks(day, { symbol, visualMinutes: Math.ceil(((compact ? COMPACT_PX : IDEA_PX) + 4) / ppm) })
  const isToday = day && day.session === day.today
  const nowMin = isToday ? ctMinutes(now) : null
  const showNow = nowMin != null && nowMin >= GRID_START_MIN && nowMin <= GRID_END_MIN
  const sessionEnd = day?.calendar ? ctMinutes(day.calendar.closeAt) : null
  const sessionStart = day?.calendar ? ctMinutes(day.calendar.openAt) : SESSION_START_MIN

  useEffect(() => {
    if (zoom === 'day' || !scrollRef.current) return
    const target = showNow ? y(nowMin) - 120 : y(SESSION_START_MIN) - 40
    scrollRef.current.scrollTop = Math.max(0, target)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, session])

  const hours = []
  for (let m = GRID_START_MIN; m <= GRID_END_MIN; m += 60) hours.push(m)
  const ticks = []
  if (zoom === 'min') for (let m = GRID_START_MIN; m < GRID_END_MIN; m += 15) if (m % 60) ticks.push(m)

  let notice = null
  if (error && !day) notice = 'Couldn’t load this day. Retrying…'
  else if (loading) notice = 'Loading…'
  else if (day && !day.calendar) notice = `Market closed — ${longDate(day.session)} is not a trading day.`
  else if (day && !day.plan.published) {
    notice = day.session < day.today ? 'No ideas were published for this day.'
      : 'No ideas published for this day yet. Ideas arrive by 8:00 AM CT, before their windows open.'
  }

  return (
    <section className="panel day" aria-label="Trading day">
      <div className="panel-head">
        <h2>{session ? longDate(session) : '—'}{day?.calendar?.earlyClose && <span className="chip">Half day</span>}</h2>
        <div className="nav">
          <button type="button" aria-label="Previous day" disabled={!session} onClick={() => onShift(shiftDay(session, -1))}>‹</button>
          <button type="button" aria-label="Next day" disabled={!session} onClick={() => onShift(shiftDay(session, 1))}>›</button>
        </div>
      </div>
      {notice && <div className="notice" role="status">{notice}</div>}
      <div className="grid-scroll" ref={scrollRef}>
        <div className="grid" style={{ height: SPAN * ppm }}>
          <div className="gutter-head">TIME CT</div>
          {day?.calendar && (
            <>
              <div className="outside-tint" style={{ top: 0, height: y(sessionStart) }} aria-hidden />
              <div className="outside-tint" style={{ top: y(sessionEnd), height: y(GRID_END_MIN) - y(sessionEnd) }} aria-hidden />
            </>
          )}
          {hours.map((m) => (
            <div key={m} className="hour" style={{ top: y(m) }}><span>{minutesLabel(m)}</span></div>
          ))}
          {ticks.map((m) => (
            <div key={m} className="tick" style={{ top: y(m) }}><span>{minutesLabel(m)}</span></div>
          ))}
          <div className="lane-area">
            {blocks.map((b) => (
              <button key={b.id} type="button" className={`block block-${b.kind}${compact ? ' compact' : ''}${selectedId === b.id ? ' selected' : ''}`}
                style={{ top: y(b.start), height: cardPx(b),
                  left: `calc(${(b.lane / b.lanes) * 100}% + 2px)`, width: `calc(${100 / b.lanes}% - 4px)` }}
                onClick={() => onSelect(b)}>
                <span className={`bdot ${b.kind === 'watching' ? 'filled' : ''}`} />
                <span className="btext"><strong>{b.title}</strong>{b.subtitle && <small>{b.subtitle}</small>}{b.detail && <small className="bdetail">{b.detail}</small>}</span>
                {b.badge && <span className="badge">{b.badge}</span>}
                {b.action && <span className="baction">{b.action}</span>}
              </button>
            ))}
            {rule && (
              <button type="button" className={`block block-rule${selectedId === rule.id ? ' selected' : ''}`}
                style={{ top: y(rule.start), height: Math.max(26, (rule.end - rule.start) * ppm), left: 2, width: 'calc(100% - 4px)' }}
                onClick={() => onSelect(rule)}>
                <ClockIcon /><span className="btext"><strong>{rule.title}</strong></span><span className="badge rule-badge">Safety rule</span>
              </button>
            )}
          </div>
          {showNow && (
            <div className="now-line" style={{ top: y(nowMin) }}><span>NOW · {minutesLabel(nowMin)}</span></div>
          )}
        </div>
      </div>
      <div className="day-foot">
        <button type="button" className={`btn outline${selectedId === 'report:summary' ? ' on' : ''}`} onClick={() => onSelect({ id: 'report:summary', kind: 'report' })}>My Day Summary</button>
        <button type="button" className={`btn outline${selectedId === 'report:ideas' ? ' on' : ''}`} onClick={() => onSelect({ id: 'report:ideas', kind: 'report' })}>How Ideas Did · Quick check → Official check</button>
      </div>
    </section>
  )
}
