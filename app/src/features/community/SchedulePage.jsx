import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ContentState, PageIdentity } from '../../components/content/ContentBlocks'
import { loadCommunityCalendar, queueTodayResearch } from './communityApi'
import ActivityCalendar, { monthTitle, shiftMonth } from './ActivityCalendar'
import ScheduleManage from './ScheduleManage'

export { monthTitle, shiftMonth }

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

export default function SchedulePage() {
  const [month, setMonth] = useState(null)
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  const [queueNotice, setQueueNotice] = useState('')
  const [queueBusy, setQueueBusy] = useState(false)

  const load = useCallback(async key => {
    setState(current => ({ ...current, status: 'loading', error: null }))
    try {
      const data = await loadCommunityCalendar(key)
      setState({ status: 'ready', data, error: null })
      setMonth(data.month)
    } catch (err) {
      setState({ status: 'error', data: null, error: err.serverMessage || err.message || 'Calendar unavailable.' })
    }
  }, [])

  useEffect(() => { load(null) }, [load])

  const data = state.data
  const programs = data?.programs
  const empty = programs && !programs.aiBots && !programs.ruleBots && !programs.researchAgents && !programs.importedSchedules && !programs.pausedBots

  return (
    <main className="tl-page" data-testid="schedule-page">
      <PageIdentity
        title="Schedule"
        description="Simulated activity and what runs next. Times are US Eastern."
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
          {(programs?.researchAgents > 0 || programs?.importedSchedules > 0) && (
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
          <ScheduleManage onChanged={() => load(month)} />
          {!data.schedulerOn && (
            <div className="tl-notice tl-notice--warn" role="status">The research scheduler is switched off, so no AI research cycles are projected.</div>
          )}
          {empty ? (
            <ContentState
              title="Nothing scheduled"
              description="Research from My Agents, or import a schedule from Community, shows up here."
              testId="cal-empty"
            >
              <span style={{ marginTop: 10, display: 'flex', gap: 8 }}>
                <Link to="/my-agents" className="tl-btn tl-btn--sm">My Agents</Link>
                <Link to="/profiles" className="tl-btn tl-btn--secondary tl-btn--sm">Community</Link>
              </span>
            </ContentState>
          ) : (
            <ActivityCalendar days={data.days} month={data.month} today={data.today} loading={state.status === 'loading'} onMonth={load} mode="personal" />
          )}
          <p className="tl-small tl-muted" data-testid="cal-gate-note">
            Imported research runs at 6:30 p.m. ET. A later pass does not ask the model again.
          </p>
        </>
      )}
    </main>
  )
}
