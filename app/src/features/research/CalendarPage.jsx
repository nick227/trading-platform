import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import pageTitleService from '../../services/pageTitleService'
import { AnalystMark, RangeBand, isEquitySymbol, profilePath } from '../../ui/research/kit'
import { getCalendar } from './researchApi'

/**
 * The research calendar: corporate events and economic releases the analysts are watching,
 * expectations that close, theses due for review, questions due and outlooks reaching the end of
 * their horizon, on one timeline. The strip at the top shows the quarter at a glance.
 */
const TYPES = Object.freeze([
  ['corporate', 'Corporate events'],
  ['economic', 'Economic releases'],
  ['expectation', 'Expectations close'],
  ['thesis_review', 'Thesis reviews'],
  ['investigation', 'Questions due'],
  ['outlook_revisit', 'Outlook revisits'],
  ['event', 'Other events']
])
const LABEL = Object.fromEntries(TYPES)
const SINGULAR = Object.freeze({ corporate: 'Corporate event', economic: 'Economic release', expectation: 'Expectation closes', thesis_review: 'Thesis review', investigation: 'Question due', outlook_revisit: 'Outlook revisit', event: 'Event' })
const DAY = 86400000
const toDate = s => new Date(`${s}T12:00:00Z`)
const iso = d => d.toISOString().slice(0, 10)
const monday = s => { const d = toDate(s); const wd = (d.getUTCDay() + 6) % 7; return iso(new Date(d - wd * DAY)) }
const fmt = (s, opts) => toDate(s).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts })

function anchorFor(item) {
  if (item.type === 'thesis_review' || item.type === 'investigation') return `${profilePath(item.author.handle)}#agenda`
  return `${profilePath(item.author.handle)}#outlook`
}

function Strip({ weeks, byWeek, today, onPick }) {
  return (
    <div className="rk-strip" role="list" aria-label="Weeks at a glance">
      {weeks.map(w => {
        const list = byWeek.get(w) ?? []
        const past = iso(new Date(toDate(w).getTime() + 6 * DAY)) < today
        const current = w === monday(today)
        return (
          <button key={w} type="button" role="listitem" className={`rk-strip__week${past ? ' is-past' : ''}${current ? ' is-now' : ''}`}
            onClick={() => onPick(w)} disabled={!list.length}
            aria-label={`Week of ${fmt(w, { month: 'long', day: 'numeric' })}: ${list.length} ${list.length === 1 ? 'item' : 'items'}`}>
            <span className="rk-strip__dots">
              {list.map(i => <span key={i.id} className="rk-strip__dot" data-analyst={i.author.handle} title={`${fmt(i.date, { month: 'short', day: 'numeric' })} · ${i.author.name} · ${i.title}`} />)}
            </span>
            <span className="rk-strip__label rk-num">{fmt(w, { month: 'short', day: 'numeric' })}</span>
          </button>
        )
      })}
    </div>
  )
}

function Item({ item, brief = false }) {
  const graded = item.grade?.result
  if (brief) {
    return (
      <li className="rk-cal__item rk-cal__item--brief" data-type={item.type}>
        <span className="rk-cal__when rk-num">{fmt(item.date, { month: 'short', day: 'numeric' })}</span>
        <span className="rk-cal__title">{item.symbol ? <span className="rk-cal__symbol">{item.symbol}</span> : null} <Link to={anchorFor(item)}>{item.title}</Link></span>
        <Link className="rk-cal__who" to={profilePath(item.author.handle)} aria-label={item.author.name}><AnalystMark handle={item.author.handle} name={item.author.name} size="sm" /></Link>
      </li>
    )
  }
  return (
    <li className="rk-cal__item" data-type={item.type}>
      <p className="rk-cal__type">{SINGULAR[item.type] ?? item.type}{item.dateBasis === 'estimated' ? <span className="rk-meta"> · date estimated</span> : null}</p>
      <p className="rk-cal__title">
        {item.symbol ? <>{isEquitySymbol(item.symbol) ? <Link className="rk-cal__symbol" to={`/assets/${encodeURIComponent(item.symbol)}`}>{item.symbol}</Link> : <span className="rk-cal__symbol">{item.symbol}</span>}{' '}</> : null}
        <Link to={anchorFor(item)}>{item.title}</Link>
      </p>
      {item.text ? <p className="rk-meta rk-cal__text">{item.text}</p> : null}
      {item.check ? <RangeBand lower={item.check.lower} upper={item.check.upper} observed={item.grade?.observedClose ?? null} result={graded ?? null} label={`${item.author.name}'s expectation for ${item.check.symbol}`} /> : null}
      {graded ? <p className={`rk-meta rk-verdict rk-verdict--${graded}`}>{graded === 'pass' ? 'Passed Alpha Engine’s grading' : graded === 'fail' ? 'Missed, graded by Alpha Engine' : 'Not gradeable'}</p> : null}
      <Link className="rk-byline rk-cal__who" to={profilePath(item.author.handle)}><AnalystMark handle={item.author.handle} name={item.author.name} size="sm" /><span>{item.author.name}</span></Link>
    </li>
  )
}

export default function CalendarPage() {
  const [params, setParams] = useSearchParams()
  const [state, setState] = useState({ status: 'loading', data: null })
  const [showEarlier, setShowEarlier] = useState(false)
  const type = params.get('type')
  const analyst = params.get('analyst')

  useEffect(() => {
    pageTitleService.setTitle('Upcoming research')
    let live = true
    Promise.resolve().then(() => getCalendar())
      .then(data => { if (live) setState({ status: 'ready', data }) })
      .catch(() => { if (live) setState({ status: 'error', data: null }) })
    return () => { live = false }
  }, [])

  const d = state.data
  const all = d?.items ?? []
  const items = all.filter(i => (!type || i.type === type) && (!analyst || i.author.handle === analyst))
  const today = d?.today ?? iso(new Date())
  const weeks = useMemo(() => {
    if (!d) return []
    const out = []
    for (let w = monday(d.from); w <= d.to; w = iso(new Date(toDate(w).getTime() + 7 * DAY))) out.push(w)
    return out
  }, [d])
  const byWeek = useMemo(() => {
    const m = new Map()
    for (const i of items) { const w = monday(i.date); m.set(w, [...(m.get(w) ?? []), i]) }
    return m
  }, [items])
  const analysts = [...new Map(all.map(i => [i.author.handle, i.author])).values()]
  const counts = all.reduce((m, i) => ({ ...m, [i.type]: (m[i.type] ?? 0) + 1 }), {})
  const set = (k, v) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }) }
  const earlier = items.filter(i => i.date < today)
  const ahead = items.filter(i => i.date >= today)
  // Six weeks ahead are laid out by day; anything further out is a short list, so the near term leads.
  const horizon = iso(new Date(toDate(monday(today)).getTime() + 42 * DAY))
  const later = ahead.filter(i => i.date >= horizon)
  const groups = [...new Set(ahead.filter(i => i.date < horizon).map(i => monday(i.date)))]
  const pick = w => {
    if (w < monday(today)) setShowEarlier(true)
    requestAnimationFrame(() => (document.getElementById(`week-${w}`) ?? (w >= horizon ? document.getElementById('cal-later') : null))?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  const days = list => [...new Set(list.map(i => i.date))].map(day => ({ day, list: list.filter(i => i.date === day) }))
  const Week = ({ w, list }) => (
    <section className="rk-cal__week" id={`week-${w}`} aria-labelledby={`wh-${w}`}>
      <h2 id={`wh-${w}`} className="rk-cal__weekhead">{w === monday(today) ? 'This week' : `Week of ${fmt(w, { month: 'long', day: 'numeric' })}`}</h2>
      {days(list).map(({ day, list: dl }) => (
        <div key={day} className={`rk-cal__day${day === today ? ' is-today' : ''}`}>
          <p className="rk-cal__date"><span className="rk-cal__dow">{fmt(day, { weekday: 'short' })}</span><span className="rk-cal__dom rk-num">{fmt(day, { day: 'numeric' })}</span><span className="rk-cal__mon">{fmt(day, { month: 'short' })}</span></p>
          <ul className="rk-cal__items">{dl.map(i => <Item key={i.id} item={i} />)}</ul>
        </div>
      ))}
    </section>
  )

  return (
    <main className="rk-page rk-cal" data-testid="research-calendar">
      <Link className="rk-back" to="/research">← Research</Link>
      <header className="rk-index-head">
        <h1 className="rk-display-l">Upcoming research</h1>
        <p className="rk-dek">What the analysts are watching, and when their work comes due for review.</p>
      </header>

      {state.status === 'loading' ? <p className="rk-meta" role="status">Loading the calendar…</p> : null}
      {state.status === 'error' ? <p className="rk-empty">The calendar could not load. Try again in a moment.</p> : null}

      {d && (
        <>
          <Strip weeks={weeks} byWeek={byWeek} today={today} onPick={pick} />

          <div className="rk-cal__filters">
            <div className="rk-filter" role="group" aria-label="What">
              <button type="button" aria-pressed={!type} onClick={() => set('type', null)}>Everything <span className="rk-num">{all.length}</span></button>
              {TYPES.filter(([k]) => counts[k]).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={type === k} onClick={() => set('type', type === k ? null : k)}>{label} <span className="rk-num">{counts[k]}</span></button>
              ))}
            </div>
            <label className="rk-cal__analyst">
              <span className="rk-visually-hidden">Analyst</span>
              <select value={analyst ?? ''} onChange={e => set('analyst', e.target.value || null)}>
                <option value="">All analysts</option>
                {analysts.map(a => <option key={a.handle} value={a.handle}>{a.name}</option>)}
              </select>
            </label>
          </div>

          {items.length === 0 ? <p className="rk-empty">Nothing on the calendar{type ? ` for ${LABEL[type].toLowerCase()}` : ''}{analyst ? ' for this analyst' : ''}.</p> : null}

          {earlier.length > 0 && (
            showEarlier
              ? [...new Set(earlier.map(i => monday(i.date)))].map(w => <Week key={w} w={w} list={earlier.filter(i => monday(i.date) === w)} />)
              : <button type="button" className="rk-btn rk-cal__earlier" onClick={() => setShowEarlier(true)}>Show {earlier.length} earlier {earlier.length === 1 ? 'item' : 'items'}</button>
          )}
          {groups.map(w => <Week key={w} w={w} list={ahead.filter(i => i.date < horizon && monday(i.date) === w)} />)}
          {later.length > 0 && (
            <section className="rk-cal__week" id="cal-later" aria-labelledby="wh-later">
              <h2 id="wh-later" className="rk-cal__weekhead">Later</h2>
              <ul className="rk-cal__items rk-cal__later">{later.map(i => <Item key={i.id} item={i} brief />)}</ul>
            </section>
          )}
        </>
      )}
    </main>
  )
}
