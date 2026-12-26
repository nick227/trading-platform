// The right rail when nothing is selected: Daily planning (Morning Plan, 2026-12-26). It helps shape the day and
// never repeats the schedule: where the day stands, why these suggestions, today's market events, the setups that
// weren't suggested, and trades still waiting for a time. Selecting anything on the schedule opens it here instead.
// On a phone the hour grid is cramped, so the rail also carries the day as a list (`agenda`).
import { conditionLabel } from '../../../server/src/v2/suggestions.js'
import { positionOf } from '../../../server/src/v2/explain.js'
import { ctTime, dollars, longDate, price } from './format.js'
import { noPlanText } from './phase.js'
import { dayStatus, marketEvents } from './dayPlan.js'
import { practiceStatus } from './practiceCopy.js'
import { itemText } from './itemCopy.js'

const HOURS_NOTE = { morning: ', only those starting in the morning (your Daily plan)', first_hour: ', only those starting in the first hour (your Daily plan)' }

function eventStatus(e, day) {
  const practicePred = e.predictionId ? day?.plan?.predictions?.find((p) => p.id === e.predictionId) : null
  const practice = practiceStatus(e, e.current?.entryPrice != null ? `Above ${price(Number(e.current.entryPrice))}` : practicePred ? conditionLabel(practicePred) : null)
  if (practice) return { text: practice.text, tone: practice.tone }
  const pos = positionOf(e.fills ?? [])
  if (e.state === 'done') return { text: pos?.pnlCents != null ? `Closed · ${dollars(pos.pnlCents, { signed: true })}` : 'Closed', tone: pos?.pnlCents > 0 ? 'up' : pos?.pnlCents < 0 ? 'down' : 'muted', todo: !e.checkIn ? 'Check in' : null }
  if (e.state === 'in_trade') return { text: 'Holding', tone: 'live' }
  // Before the buy, say what it is waiting for: "Watching · Above $683.50" (the trade's own price, else the setup's).
  const entry = e.current?.entryPrice != null ? Number(e.current.entryPrice) : null
  const pred = e.predictionId ? day?.plan?.predictions?.find((p) => p.id === e.predictionId) : null
  const cond = entry != null ? `Above ${price(entry)}` : pred ? conditionLabel(pred) : null
  const label = e.state === 'watching' ? 'Watching' : 'Scheduled'
  return { text: cond ? `${label} · ${cond}` : label, tone: e.state === 'watching' ? 'live' : 'plain' }
}

export function dayRows(day, picks = [], { kind = 'suggestion' } = {}) {
  const events = (day?.events ?? []).filter((e) => e.kind === 'trade' && e.current && !['skipped', 'cancelled'].includes(e.state))
  // Reminders and price alerts are schedule items too: listed with the trades, in time order.
  const items = (day?.events ?? []).filter((e) => (e.kind === 'reminder' || e.kind === 'alert') && e.current && e.state !== 'cancelled')
  const rows = [
    ...events.map((e) => ({ id: `event:${e.id}`, kind: 'event', at: e.current.windowStartAt, symbol: e.symbol, event: e, ...eventStatus(e, day) })),
    ...items.map((e) => { const t = itemText(e); return { id: `event:${e.id}`, kind: 'event', at: e.current.windowStartAt, symbol: e.symbol ?? '', event: e,
      text: e.kind === 'alert' ? `${t.type} · ${t.title.replace(`${e.symbol} · `, '')} · ${t.status}` : `${t.type} · ${t.title} · ${t.status}`, tone: e.state === 'done' ? 'muted' : 'plain' } }),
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

/**
 * The day at a glance, under the month on every view: where the day stands, what is on it, and how many trades to
 * suggest. On a phone (no left rail) it heads the Daily planning rail instead.
 */
export function DaySummary({ day, picks = [], suggestionCount, onSuggestionCount = null, onReviewDay = null }) {
  const { counts, next } = dayStatus(day, picks)
  const isPast = day?.session && day?.today && day.session < day.today
  const afterClose = day?.session === day?.today && day?.calendar?.closeAt && day?.now && Date.parse(day.now) >= Date.parse(day.calendar.closeAt)
  const traded = (day?.events ?? []).some((e) => e.kind === 'trade' && (e.fills?.length ?? 0) > 0)
  const countText = [
    counts.suggested && `${counts.suggested} suggested`,
    counts.scheduled && `${counts.scheduled} scheduled`,
    counts.watching && `${counts.watching} watching`,
    counts.practicing && `${counts.practicing} practicing`,
    counts.holding && `${counts.holding} holding`,
    counts.done && `${counts.done} done`,
  ].filter(Boolean).join(' · ')
  return (
    <section className="panel day-summary" aria-label="Your day">
      <div className="day-summary-head">
        <h2>{day?.session && day.session !== day.today ? longDate(day.session) : 'Today'}</h2>
        {next && <p className="day-plan-next" role="status">{next}</p>}
      </div>
      {!day ? <p className="day-plan-counts muted">Loading…</p> : !day.calendar ? <p className="day-plan-counts muted">The market is closed this day.</p> : (
        <>
          {(countText || !isPast) && <p className="day-plan-counts">{countText || 'Nothing scheduled yet.'}</p>}
          {onSuggestionCount && !isPast && (
            <div className="suggest-count" role="group" aria-label="Trades suggested per day">
              <span className="muted small">Suggest</span>
              <button type="button" className="btn ghost small" aria-label="Fewer suggestions" disabled={suggestionCount <= 1} onClick={() => onSuggestionCount(suggestionCount - 1)}>−</button>
              <span className="tabular-nums">{suggestionCount}</span>
              <button type="button" className="btn ghost small" aria-label="More suggestions" disabled={suggestionCount >= 20} onClick={() => onSuggestionCount(suggestionCount + 1)}>+</button>
              <span className="muted small">trades a day</span>
            </div>
          )}
          {onReviewDay && traded && (isPast || afterClose) && (
            <button type="button" className="btn outline small" onClick={onReviewDay}>Review the day</button>
          )}
        </>
      )}
    </section>
  )
}

export function DayList({ day, picks = [], more = [], suggestionCount, onSuggestionCount = null, selectedId, onSelect, onOpenDraft = null, onReviewDay = null, agenda = false, summary = false }) {
  const rows = dayRows(day, picks)
  const extra = dayRows({ events: [] }, more, { kind: 'setup' })
  const isPast = day?.session && day?.today && day.session < day.today
  const events = marketEvents(day)
  const menu = [...new Set((day?.plan?.predictions ?? []).map((p) => p.symbol))]

  let empty = null
  if (!day) empty = 'Loading…'
  else if (!day.calendar) empty = 'The market is closed this day.'
  else if (!rows.length && isPast) empty = 'No trades this day.'
  else if (!rows.length && !day.plan?.published) empty = noPlanText(day)

  return (
    <section className="panel day-list day-plan" aria-label="Daily planning">
      {summary && <DaySummary day={day} picks={picks} suggestionCount={suggestionCount} onSuggestionCount={onSuggestionCount} onReviewDay={onReviewDay} />}
      <div className="panel-head"><h2>Daily planning</h2></div>

      {/* What CadenceDesk does is said once, in today's brief (TodayBrief), not repeated here. */}
      {empty && <p className="panel-empty">{empty}</p>}

      {agenda && rows.length > 0 && (
        <ul className="day-rows" aria-label="The day in order">
          {rows.map((r) => <Row key={r.id} r={r} selected={selectedId === r.id} onSelect={onSelect} />)}
        </ul>
      )}

      {day?.plan?.published && !isPast && (
        <section className="day-plan-section" aria-label="Why these">
          <h3>Why these</h3>
          <p>
            Alpha Engine publishes the same three setups each morning for {menu.join(', ') || 'the desk’s stocks'}.
            We suggest them in time order, one per stock first{HOURS_NOTE[day?.hours] ?? ''}. None has a proven edge yet, so treat them as practice.
          </p>
        </section>
      )}

      {events.length > 0 && (
        <section className="day-plan-section" aria-label="Market events">
          <h3>Market events</h3>
          <ul className="plan-events">
            {events.map((e) => <li key={e.key}><span className="plan-events-when tabular-nums">{e.when}</span><span>{e.text}</span></li>)}
          </ul>
        </section>
      )}

      {extra.length > 0 && (
        <section className="day-plan-section" aria-label="Other setups">
          <h3>Other setups today</h3>
          <ul className="day-rows">{extra.map((r) => <Row key={r.id} r={r} selected={selectedId === r.id} onSelect={onSelect} />)}</ul>
        </section>
      )}

      {onOpenDraft && (day?.unscheduled ?? []).length > 0 && (
        <section className="day-plan-section" aria-label="Not scheduled yet">
          <h3>Not scheduled yet</h3>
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
        </section>
      )}
    </section>
  )
}
