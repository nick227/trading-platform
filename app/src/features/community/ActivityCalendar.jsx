import { useEffect, useMemo, useState } from 'react'
import { ContentSection } from '../../components/content/ContentBlocks'
import { plural, sessionDate } from '../../ui/format'
import { loadCompletedResearch } from './communityApi'
import { PublishedResearchBody } from './PublishedResearch'
import './schedule.css'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const KIND_LABEL = {
  fill: 'Simulated trade', decision: 'Decision', risk_hold: 'Risk hold', research: 'Research',
  research_queued: 'Research queued', educational_research: 'Educational research',
  settle: 'Order settlement', watch: 'Rule bots', monitor: 'Evidence check', proposal_deadline: 'Review deadline'
}

export function shiftMonth(key, delta) {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function monthTitle(key) {
  const [y, m] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

function leadingBlanks(firstDate) {
  return new Date(`${firstDate}T12:00:00Z`).getUTCDay()
}

function DayCell({ day, selected, onSelect }) {
  const a = day.activity
  const pastTotal = a.fills + a.decisions + a.riskHolds + a.research
  const upcoming = day.scheduled.length
  const label = [
    sessionDate(day.date, { year: true }),
    !day.tradingDay ? 'market closed' : null,
    pastTotal ? plural(pastTotal, 'recorded event') : null,
    upcoming ? plural(upcoming, 'scheduled task') : null
  ].filter(Boolean).join(', ')
  return (
    <button
      type="button"
      className={['tl-cal-day', day.isToday && 'is-today', !day.tradingDay && 'is-closed', selected && 'is-selected'].filter(Boolean).join(' ')}
      aria-label={label}
      aria-pressed={selected}
      data-testid={`cal-day-${day.date}`}
      onClick={() => onSelect(day.date)}
    >
      <span className="tl-cal-day__num">{Number(day.date.slice(8))}</span>
      <span className="tl-cal-day__marks" aria-hidden="true">
        {a.fills > 0 && <span className="tl-cal-chip tl-cal-chip--fill">{a.fills}</span>}
        {a.research > 0 && <span className="tl-cal-chip tl-cal-chip--research">{a.research}</span>}
        {a.riskHolds > 0 && <span className="tl-cal-chip tl-cal-chip--hold">{a.riskHolds}</span>}
        {a.decisions > 0 && <span className="tl-cal-chip tl-cal-chip--decision">{a.decisions}</span>}
        {upcoming > 0 && <span className="tl-cal-chip tl-cal-chip--scheduled">{upcoming}</span>}
      </span>
    </button>
  )
}

function ResearchDetail({ sessionId }) {
  const [state, setState] = useState({ status: 'idle', data: null, error: '' })
  const open = async () => {
    setState({ status: 'loading', data: null, error: '' })
    try {
      setState({ status: 'ready', data: await loadCompletedResearch(sessionId), error: '' })
    } catch (err) {
      setState({ status: 'error', data: null, error: err.serverMessage || err.message || 'Research could not be opened.' })
    }
  }
  return (
    <div>
      <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" onClick={open} disabled={state.status === 'loading'}>
        {state.status === 'loading' ? 'Opening…' : 'Open research'}
      </button>
      {state.status === 'error' && <p role="alert" className="tl-neg tl-small">{state.error}</p>}
      {state.data && <div data-testid="completed-research"><PublishedResearchBody item={state.data} /></div>}
    </div>
  )
}

function DayDetail({ day, mode }) {
  if (!day) return null
  const a = day.activity
  return (
    <aside className="tl-cal-detail" data-testid="cal-detail" aria-label={`Details for ${sessionDate(day.date, { year: true })}`}>
      <h3 className="tl-content-subheading">
        {sessionDate(day.date, { year: true })}
        {day.isToday && <span className="tl-tag" style={{ marginLeft: 8 }}>Today</span>}
      </h3>
      <p className="tl-small tl-muted">
        {!day.tradingDay ? 'Market closed.' : day.earlyClose ? 'Early close.' : 'Regular session.'}
      </p>
      {day.scheduled.length > 0 && (
        <section>
          <h4 className="tl-cal-detail__head">Scheduled</h4>
          <ul className="tl-cal-list">
            {day.scheduled.map((item, index) => (
              <li key={`${item.kind}-${item.botName ?? ''}-${index}`} data-kind={item.kind}>
                <span className="tl-cal-time">{item.time} ET</span>
                <span>
                  <strong>{KIND_LABEL[item.kind] ?? item.kind}</strong> · {item.label}
                  {(item.botName || item.agentName) && <span className="tl-muted"> · {item.botName ?? item.agentName}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {day.items.length > 0 && (
        <section>
          <h4 className="tl-cal-detail__head">Recorded</h4>
          <ul className="tl-cal-list">
            {day.items.map((item, index) => (
              <li key={`${item.kind}-${item.at}-${index}`} data-kind={item.kind}>
                <span className="tl-cal-time">
                  {new Date(item.at).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })}
                </span>
                <span>
                  <strong>{KIND_LABEL[item.kind] ?? item.kind}</strong> · {item.label}
                  {(item.botName || item.agentName) && <span className="tl-muted"> · {item.botName ?? item.agentName}</span>}
                  {item.summary && <span className="tl-muted"> — {item.summary}</span>}
                  {item.evidence?.length > 0 && (
                    <ul>
                      {item.evidence.map(line => <li key={line}>{line}</li>)}
                    </ul>
                  )}
                  {item.conclusions?.length > 0 && (
                    <ul>
                      {item.conclusions.map(conclusion => (
                        <li key={conclusion.claim}>{conclusion.claim}{conclusion.assessment ? ` · ${conclusion.assessment}` : ''}</li>
                      ))}
                    </ul>
                  )}
                  {item.revisions?.length > 0 && (
                    <ul>
                      {item.revisions.map(revision => <li key={revision.statement}>{revision.status}: {revision.statement}</li>)}
                    </ul>
                  )}
                  {item.outcomes?.length > 0 && (
                    <ul>
                      {item.outcomes.map(outcome => <li key={outcome.summary}>{outcome.status}: {outcome.summary}</li>)}
                    </ul>
                  )}
                  {mode === 'personal' && item.kind === 'research' && item.sessionId && <ResearchDetail sessionId={item.sessionId} />}
                </span>
              </li>
            ))}
          </ul>
          <p className="tl-small tl-muted">
            {a.fills} {a.fills === 1 ? 'trade' : 'trades'}, {a.research} research, {a.decisions} decisions
            {a.riskHolds ? `, ${a.riskHolds} risk ${a.riskHolds === 1 ? 'hold' : 'holds'}` : ''}
          </p>
        </section>
      )}
      {!day.scheduled.length && !day.items.length && (
        <p className="tl-small tl-muted" data-testid="cal-day-empty">
          {day.isFuture ? 'Nothing scheduled.' : 'Nothing was recorded on this day.'}
        </p>
      )}
    </aside>
  )
}

export default function ActivityCalendar({ days, month, today, loading, onMonth, mode = 'personal' }) {
  const [selected, setSelected] = useState(null)
  useEffect(() => {
    if (!days?.length) return
    setSelected(current => (current && current.startsWith(month) ? current : (today?.startsWith(month) ? today : days[0].date)))
  }, [days, month, today])
  const selectedDay = useMemo(() => days?.find(day => day.date === selected) ?? null, [days, selected])
  if (!days?.length) return null
  return (
    <ContentSection
      title={month ? monthTitle(month) : 'Calendar'}
      testId="section-calendar"
      action={
        <div className="tl-cal-nav">
          <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" onClick={() => onMonth(shiftMonth(month, -1))} aria-label="Previous month" disabled={loading}>←</button>
          <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" onClick={() => onMonth(null)} disabled={loading}>Today</button>
          <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" onClick={() => onMonth(shiftMonth(month, 1))} aria-label="Next month" disabled={loading}>→</button>
        </div>
      }
    >
      <div className="tl-cal-layout" aria-busy={loading || undefined} data-mode={mode}>
        <div>
          <div className="tl-cal-grid" role="group" aria-label="Month">
            {WEEKDAYS.map(day => <div key={day} className="tl-cal-weekday" aria-hidden="true">{day}</div>)}
            {Array.from({ length: leadingBlanks(days[0].date) }, (_, index) => <div key={`b${index}`} />)}
            {days.map(day => <DayCell key={day.date} day={day} selected={day.date === selected} onSelect={setSelected} />)}
          </div>
          <ul className="tl-cal-legend" aria-label="Legend">
            <li><span className="tl-cal-chip tl-cal-chip--fill" /> Simulated trades</li>
            <li><span className="tl-cal-chip tl-cal-chip--research" /> Research completed</li>
            <li><span className="tl-cal-chip tl-cal-chip--decision" /> Decisions</li>
            <li><span className="tl-cal-chip tl-cal-chip--hold" /> Risk holds</li>
            <li><span className="tl-cal-chip tl-cal-chip--scheduled" /> Scheduled</li>
          </ul>
        </div>
        <DayDetail day={selectedDay} mode={mode} />
      </div>
    </ContentSection>
  )
}
