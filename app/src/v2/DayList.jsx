// The right rail (cockpit lift): one list for the day, in time order. Your trades, then suggestions. One line each,
// no buttons on the rows; clicking a row opens the Trade screen. Replaces the Schedule / Ideas tabs.
import { useState } from 'react'
import { conditionLabel } from '../../../server/src/v2/suggestions.js'
import { positionOf } from '../../../server/src/v2/explain.js'
import { ctTime, dollars, longDate, price } from './format.js'
import { noPlanText } from './phase.js'

function eventStatus(e, day) {
  const pos = positionOf(e.fills ?? [])
  if (e.state === 'done') return { text: pos?.pnlCents != null ? `Closed · ${dollars(pos.pnlCents, { signed: true })}` : 'Closed', tone: pos?.pnlCents > 0 ? 'up' : pos?.pnlCents < 0 ? 'down' : 'muted', todo: !e.checkIn ? 'Check in' : null }
  if (e.state === 'in_trade') return { text: 'Holding', tone: 'live' }
  // Before the buy, say what it is waiting for: "Scheduled · Above $683.50" (the trade's own price, else the setup's).
  const entry = e.current?.entryPrice != null ? Number(e.current.entryPrice) : null
  const pred = e.predictionId ? day?.plan?.predictions?.find((p) => p.id === e.predictionId) : null
  const cond = entry != null ? `Above ${price(entry)}` : pred ? conditionLabel(pred) : null
  const label = e.state === 'watching' ? 'Waiting to buy' : 'Scheduled'
  return { text: cond ? `${label} · ${cond}` : label, tone: e.state === 'watching' ? 'live' : 'plain' }
}

export function dayRows(day, picks = [], { kind = 'suggestion' } = {}) {
  const events = (day?.events ?? []).filter((e) => e.kind === 'trade' && e.current && !['skipped', 'cancelled'].includes(e.state))
  const rows = [
    ...events.map((e) => ({ id: `event:${e.id}`, kind: 'event', at: e.current.windowStartAt, symbol: e.symbol, event: e, ...eventStatus(e, day) })),
    // Suggestions are tagged "Suggested"; other setups are just the setup, so the tag keeps its meaning.
    ...picks.map((p) => ({ id: `suggestion:${p.id}`, kind, at: p.windowStartAt, symbol: p.symbol, prediction: p, text: conditionLabel(p), tone: kind === 'suggestion' ? 'suggested' : 'plain' })),
  ]
  return rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.kind === 'event' ? -1 : 1))
}

function Row({ r, selected, onSelect }) {
  return (
    <li>
      <button type="button" className={`day-row day-row-${r.kind}${selected ? ' selected' : ''}`} onClick={() => onSelect(r)}>
        <span className="day-row-time tabular-nums">{ctTime(r.at)}</span>
        <strong className="day-row-sym tabular-nums">{r.symbol}</strong>
        <span className={`day-row-status tone-${r.tone}`}>{r.kind === 'suggestion' ? <><span className="day-row-tag">Suggested</span> · {r.text}</> : r.text}</span>
        {r.todo && <span className="day-row-todo">{r.todo}</span>}
      </button>
    </li>
  )
}

export function DayList({ day, picks = [], more = [], suggestionCount, onSuggestionCount = null, selectedId, onSelect, onOpenDraft = null, onReviewDay = null }) {
  const [showMore, setShowMore] = useState(false)
  const rows = dayRows(day, picks)
  const extra = dayRows({ events: [] }, more, { kind: 'setup' })
  const isPast = day?.session && day?.today && day.session < day.today
  const afterClose = day?.session === day?.today && day?.calendar?.closeAt && day?.now && Date.parse(day.now) >= Date.parse(day.calendar.closeAt)
  const traded = (day?.events ?? []).some((e) => e.kind === 'trade' && (e.fills?.length ?? 0) > 0)
  let empty = null
  if (!day) empty = 'Loading…'
  else if (!day.calendar) empty = 'The market is closed this day.'
  else if (!rows.length && isPast) empty = 'No trades this day.'
  else if (!rows.length && !day.plan?.published) empty = noPlanText(day)
  else if (!rows.length) empty = 'No open suggestions left today.'
  return (
    <section className="panel day-list" aria-label="Today">
      <div className="panel-head">
        <h2>{day?.session && day.session !== day.today ? longDate(day.session) : 'Today'}</h2>
        {onSuggestionCount && !isPast && day?.calendar && (
          <div className="suggest-count" role="group" aria-label="Trades suggested per day">
            <span className="muted small">Suggest</span>
            <button type="button" className="btn ghost small" aria-label="Fewer suggestions" disabled={suggestionCount <= 1} onClick={() => onSuggestionCount(suggestionCount - 1)}>−</button>
            <span className="tabular-nums">{suggestionCount}</span>
            <button type="button" className="btn ghost small" aria-label="More suggestions" disabled={suggestionCount >= 20} onClick={() => onSuggestionCount(suggestionCount + 1)}>+</button>
            <span className="muted small">a day</span>
          </div>
        )}
      </div>
      {empty ? <p className="panel-empty">{empty}</p> : (
        <ul className="day-rows">
          {rows.map((r) => <Row key={r.id} r={r} selected={selectedId === r.id} onSelect={onSelect} />)}
        </ul>
      )}
      {onReviewDay && traded && (isPast || afterClose) && (
        <div className="day-more">
          <button type="button" className="btn outline small" onClick={onReviewDay}>Review the day</button>
        </div>
      )}
      {onOpenDraft && (day?.unscheduled ?? []).length > 0 && (
        <div className="day-more">
          <p className="muted small">Not scheduled yet</p>
          <ul className="day-rows">
            {day.unscheduled.map((e) => (
              <li key={e.id}>
                <button type="button" className="day-row day-row-draft" onClick={() => onOpenDraft(e)}>
                  <span className="day-row-time">—</span>
                  <strong className="day-row-sym tabular-nums">{e.symbol ?? '—'}</strong>
                  <span className="day-row-status">{e.title || 'Your trade'} · pick a time</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {extra.length > 0 && (
        <div className="day-more">
          <button type="button" className="link-btn small" aria-expanded={showMore} onClick={() => setShowMore((x) => !x)}>
            {showMore ? 'Hide other setups' : `Other setups (${extra.length})`}
          </button>
          {showMore && <ul className="day-rows">{extra.map((r) => <Row key={r.id} r={r} selected={selectedId === r.id} onSelect={onSelect} />)}</ul>}
        </div>
      )}
    </section>
  )
}
