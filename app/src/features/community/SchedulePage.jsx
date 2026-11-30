import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ContentSection, ContentState, PageIdentity } from '../../components/content/ContentBlocks'
import { plural, sessionDate } from '../../ui/format'
import { loadCommunityCalendar, queueTodayResearch } from './communityApi'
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

function researchNotice(result) {
  const admitted = result.admitted || []
  if (!admitted.length) return `No educational research is due for ${result.date}. No model was called and no order is placed.`
  const ran = admitted.filter(item => item.executed).length
  const waiting = admitted.filter(item => item.status === 'queued').length
  if (ran && waiting) {
    return `Completed ${ran} paper research session(s) for ${result.date}. ${waiting} still waiting because research AI is not enabled. No order is placed.`
  }
  if (ran) return `Completed ${ran} paper research session(s) for ${result.date}. No order is placed.`
  if (waiting) {
    return `Research for ${result.date} is saved and waiting. Research AI is not enabled, so no model was called and no order is placed.`
  }
  return `Research for ${result.date} is already recorded. No new model call was made and no order is placed.`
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

function DayDetail({ day }) {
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
            {day.scheduled.map((s, i) => (
              <li key={`${s.kind}-${s.botId ?? s.agentName ?? ''}-${i}`} data-kind={s.kind}>
                <span className="tl-cal-time">{s.time} ET</span>
                <span>
                  <strong>{KIND_LABEL[s.kind] ?? s.kind}</strong> · {s.label}
                  {(s.botName || s.agentName) && <span className="tl-muted"> · {s.botName ?? s.agentName}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {day.items.length > 0 && (
        <section>
          <h4 className="tl-cal-detail__head">
            Recorded · {a.fills} {a.fills === 1 ? 'trade' : 'trades'}, {a.research} research, {a.decisions} decisions
            {a.riskHolds ? `, ${a.riskHolds} risk ${a.riskHolds === 1 ? 'hold' : 'holds'}` : ''}
          </h4>
          <ul className="tl-cal-list">
            {day.items.map((it, i) => (
              <li key={`${it.kind}-${it.at}-${i}`} data-kind={it.kind}>
                <span className="tl-cal-time">
                  {new Date(it.at).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })}
                </span>
                <span>
                  <strong>{KIND_LABEL[it.kind] ?? it.kind}</strong> · {it.label}
                  {(it.botName || it.agentName) && <span className="tl-muted"> · {it.botName ?? it.agentName}</span>}
                </span>
              </li>
            ))}
          </ul>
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

export default function SchedulePage() {
  const [month, setMonth] = useState(null)
  const [selected, setSelected] = useState(null)
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  const [queueNotice, setQueueNotice] = useState('')
  const [queueBusy, setQueueBusy] = useState(false)

  const load = useCallback(async key => {
    setState(s => ({ ...s, status: 'loading', error: null }))
    try {
      const data = await loadCommunityCalendar(key)
      setState({ status: 'ready', data, error: null })
      setMonth(data.month)
      setSelected(prev => (prev && prev.startsWith(data.month) ? prev : (data.today.startsWith(data.month) ? data.today : `${data.month}-01`)))
    } catch (err) {
      setState({ status: 'error', data: null, error: err.serverMessage || err.message || 'Calendar unavailable.' })
    }
  }, [])

  useEffect(() => { load(null) }, [load])

  const data = state.data
  const selectedDay = useMemo(() => data?.days.find(d => d.date === selected) ?? null, [data, selected])
  const go = delta => month && load(shiftMonth(month, delta))
  const p = data?.programs
  const empty = p && !p.aiBots && !p.ruleBots && !p.researchAgents && !p.importedSchedules && !p.pausedBots

  return (
    <main className="tl-page" data-testid="schedule-page">
      <PageIdentity
        title="Schedule & activity"
        description="One calendar for your simulated bots and research agents: what ran, what it did, and what is scheduled next. Times are US Eastern."
        action={
          <span style={{ display: 'flex', gap: 8 }}>
            <Link to="/my-agents" className="tl-btn tl-btn--secondary tl-btn--sm">My Agents</Link>
            <Link to="/profiles" className="tl-btn tl-btn--secondary tl-btn--sm">Community</Link>
          </span>
        }
      />

      {state.status === 'error' && (
        <ContentState title="Calendar unavailable" description={state.error} tone="error">
          <button type="button" className="tl-btn tl-btn--sm" onClick={() => load(month)}>Retry</button>
        </ContentState>
      )}
      {state.status === 'loading' && !data && <p role="status">Loading calendar…</p>}

      {data && (
        <>
          {p && (
            <dl className="tl-cal-programs" data-testid="cal-programs" aria-label="What is on your schedule">
              <div><dt>AI bots</dt><dd>{p.aiBots}</dd></div>
              <div><dt>Rule bots</dt><dd>{p.ruleBots}</dd></div>
              <div><dt>Research agents</dt><dd>{p.researchAgents}</dd></div>
              <div><dt>Imported research</dt><dd>{p.importedSchedules}</dd></div>
              <div><dt>Evidence monitors</dt><dd>{p.activeMonitors}</dd></div>
              <div><dt>Awaiting your review</dt><dd>{p.pendingProposals}</dd></div>
              <div><dt>Paused bots</dt><dd>{p.pausedBots}</dd></div>
            </dl>
          )}

          {(p?.researchAgents > 0 || p?.importedSchedules > 0) && (
            <button type="button" className="tl-btn tl-btn--sm" data-testid="queue-research" disabled={queueBusy}
              onClick={async () => {
                setQueueBusy(true)
                setQueueNotice('')
                try {
                  const result = await queueTodayResearch()
                  setQueueNotice(researchNotice(result))
                  await load(month)
                } catch (err) {
                  setQueueNotice(err.serverMessage || err.message || 'Research could not be run.')
                } finally {
                  setQueueBusy(false)
                }
              }}>
              Run today's research
            </button>
          )}
          {queueNotice && <p role="status" className="tl-section-note">{queueNotice}</p>}

          {!data.schedulerOn && (
            <div className="tl-notice tl-notice--warn" role="status">The research scheduler is switched off, so no AI research cycles are projected.</div>
          )}

          {empty ? (
            <ContentState
              title="Nothing to schedule yet"
              description="Open My Agents to run research, or import an educational schedule from Community. Recorded simulated activity appears here."
              testId="cal-empty"
            >
              <span style={{ marginTop: 10, display: 'flex', gap: 8 }}>
                <Link to="/my-agents" className="tl-btn tl-btn--sm">My Agents</Link>
                <Link to="/profiles" className="tl-btn tl-btn--secondary tl-btn--sm">Community</Link>
              </span>
            </ContentState>
          ) : (
            <ContentSection
              title={month ? monthTitle(month) : 'Calendar'}
              testId="section-calendar"
              action={
                <div className="tl-cal-nav">
                  <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" onClick={() => go(-1)} aria-label="Previous month" disabled={state.status === 'loading'}>←</button>
                  <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" onClick={() => load(null)} disabled={state.status === 'loading'}>Today</button>
                  <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" onClick={() => go(1)} aria-label="Next month" disabled={state.status === 'loading'}>→</button>
                </div>
              }
            >
              <div className="tl-cal-layout" aria-busy={state.status === 'loading' || undefined}>
                <div>
                  <div className="tl-cal-grid" role="group" aria-label="Month">
                    {WEEKDAYS.map(w => <div key={w} className="tl-cal-weekday" aria-hidden="true">{w}</div>)}
                    {Array.from({ length: leadingBlanks(data.days[0].date) }, (_, i) => <div key={`b${i}`} />)}
                    {data.days.map(day => (
                      <DayCell key={day.date} day={day} selected={day.date === selected} onSelect={setSelected} />
                    ))}
                  </div>
                  <ul className="tl-cal-legend" aria-label="Legend">
                    <li><span className="tl-cal-chip tl-cal-chip--fill" /> Simulated trades</li>
                    <li><span className="tl-cal-chip tl-cal-chip--research" /> Research completed</li>
                    <li><span className="tl-cal-chip tl-cal-chip--decision" /> Decisions</li>
                    <li><span className="tl-cal-chip tl-cal-chip--hold" /> Risk holds</li>
                    <li><span className="tl-cal-chip tl-cal-chip--scheduled" /> Scheduled</li>
                  </ul>
                </div>
                <DayDetail day={selectedDay} />
              </div>
            </ContentSection>
          )}

          <p className="tl-small tl-muted" data-testid="cal-gate-note">
            Educational research you import runs on the existing 6:30 p.m. ET clock. The 8:30 p.m. retry does not call the model again. Execution schedules are not imported.
          </p>
        </>
      )}
    </main>
  )
}
