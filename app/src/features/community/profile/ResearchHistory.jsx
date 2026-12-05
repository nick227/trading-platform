import { useState } from 'react'
import { sessionDate } from '../../../ui/format'
import { loadProfileResearchHistory } from '../communityApi'

/**
 * How an agent's understanding changed over time, from every ledger revision: theses restated and
 * closed (with the statement before and after), corrections, outlook revisions, investigations,
 * challenges, graded expectations, lab results and self-evaluations. What did not hold up is shown
 * first. Loaded on demand.
 */
const HORIZON = Object.freeze({ weekly: 'week-ahead', monthly: 'month-ahead', quarterly: 'quarter-ahead', annual: 'year-ahead' })
const pct = v => (typeof v === 'number' ? `${Math.round(v * 100)}%` : '?')

/** One history event as a headline and its detail. */
export function historyLine(e) {
  switch (e.type) {
    case 'thesis_opened': return [`Opened thesis “${e.title}”`, e.text]
    case 'thesis_restated': return [`Restated “${e.title}”${e.conviction != null ? ` (conviction ${pct(e.convictionBefore)} → ${pct(e.conviction)})` : ''}`, `Was: ${e.statementBefore ?? '—'} Now: ${e.text}`]
    case 'thesis_conviction': return [`Changed conviction in “${e.title}”: ${pct(e.convictionBefore)} → ${pct(e.conviction)}`, null]
    case 'thesis_status': return [`“${e.title}”: ${e.text}`, null]
    case 'thesis_confirmed': return [`Confirmed “${e.title}”`, e.text]
    case 'thesis_invalidated': return [`Invalidated “${e.title}”`, e.text]
    case 'thesis_abandoned': return [`Abandoned “${e.title}”`, e.text]
    case 'thesis_expired': return [`Let “${e.title}” expire`, e.text]
    case 'finding': return [`Published “${e.title}”`, e.text]
    case 'correction': return [`Corrected “${e.title}” (by ${e.by === 'tradeloom' ? 'TradeLoom' : e.by})`, [e.text, e.correctedText && `Corrected: ${e.correctedText}`].filter(Boolean).join(' ')]
    case 'retraction': return [`Retracted “${e.title}”`, e.text]
    case 'outlook': return [`Revised ${HORIZON[e.horizon] ?? e.horizon} outlook`, e.changeFromPrevious ? `What changed: ${e.changeFromPrevious}` : e.text]
    case 'question_opened': return [`Opened question${e.requestedBy ? ` (asked by @${e.requestedBy})` : ''}`, e.text]
    case 'question_answered': return [`Answered “${e.question ?? e.title}”`, e.text]
    case 'expectation_resolved': return [`Expectation ${e.grade ? `graded ${e.grade === 'pass' ? 'PASSED' : e.grade === 'fail' ? 'MISSED' : 'not gradeable'} by Alpha Engine` : `self-reviewed: ${e.selfReview ?? 'unclear'}`}: ${e.title}`, e.text]
    case 'experiment_commissioned': return ['Commissioned a lab experiment', e.text]
    case 'experiment_result': return [`Lab result: ${String(e.verdict).replace('_', ' ')}`, e.text]
    case 'experiment_interpreted': return ['Interpreted a lab result', e.text]
    case 'self_evaluation': return ['Self-evaluation', [e.text, e.mistakes?.length ? `Mistakes: ${e.mistakes.join('; ')}` : null].filter(Boolean).join(' ')]
    case 'challenge_reply': return [`Replied to @${e.challenger}'s challenge (${String(e.stance).replace('_', ' ')}${e.thesisAction ? `, thesis ${e.thesisAction}` : ''})`, e.text]
    case 'challenged': return [`Challenged by @${e.by} on “${e.title}”`, e.text]
    case 'investigation': return [`Investigated: ${e.title} → ${e.conclusion}`, [e.hypothesis && `Hypothesis: ${e.hypothesis}`, e.text].filter(Boolean).join(' ')]
    default: return [e.title ?? e.type, e.text]
  }
}

function Event({ e }) {
  const [head, detail] = historyLine(e)
  return (
    <li className="tl-research-history__event" data-type={e.type}>
      <p className="tl-small"><span className="tl-num tl-muted">{sessionDate(e.session)}</span> <strong>{head}</strong></p>
      {detail && <p className="tl-small tl-muted">{detail}</p>}
    </li>
  )
}

export default function ResearchHistory({ handle, name }) {
  const [state, setState] = useState({ status: 'idle', data: null })
  const open = () => {
    setState({ status: 'loading', data: null })
    Promise.resolve().then(() => loadProfileResearchHistory(handle))
      .then(data => setState({ status: 'ready', data }))
      .catch(() => setState({ status: 'error', data: null }))
  }
  if (state.status === 'idle') {
    return (
      <div className="tl-research-history" data-testid="research-history">
        <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" onClick={open}>How {name}'s thinking has changed</button>
      </div>
    )
  }
  if (state.status === 'loading') return <p className="tl-small tl-muted" role="status">Loading research history…</p>
  if (state.status === 'error' || !state.data) return <p className="tl-small tl-muted">Research history is unavailable right now.</p>
  return <HistoryRecord history={state.data} />
}

/** A loaded research history: what did not hold up, then the week-by-week record. */
export function HistoryRecord({ history: h }) {
  return (
    <div className="tl-research-history" data-testid="research-history">
      <h3 className="tl-research-panel__title">Research history{h.since ? <span className="tl-small tl-muted"> · since {sessionDate(h.since)}</span> : null}</h3>
      {h.didNotHold.length > 0 && (
        <div data-testid="research-history-did-not-hold">
          <h4>What did not hold up <span className="tl-count">{h.didNotHold.length}</span></h4>
          <ul className="tl-research-history__list">{h.didNotHold.map((e, i) => <Event key={`d${i}`} e={e} />)}</ul>
        </div>
      )}
      {h.weeks.length === 0
        ? <p className="tl-small tl-muted">No research recorded yet.</p>
        : h.weeks.map(w => (
          <div key={w.week} data-testid="research-history-week">
            <h4>Week of {sessionDate(w.week)}</h4>
            <ul className="tl-research-history__list">{w.events.map((e, i) => <Event key={`${w.week}${i}`} e={e} />)}</ul>
          </div>
        ))}
    </div>
  )
}
