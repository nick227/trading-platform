import ResearchHistory from './ResearchHistory'
import { Corrections, DebateThread, ExpectationResult, HorizonOutlook, Investigation, PeerRequest, Relationships, Experiment, SelfEvaluation } from '../../../ui/research/ResearchRecord'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { sessionDate } from '../../../ui/format'
import { loadProfileResearch } from '../communityApi'
import EvidenceChip from '../../../ui/EvidenceChip'

const THESIS_STATUS = Object.freeze({
  forming: 'Forming', investigating: 'Investigating', active: 'Active', under_review: 'Under review',
  confirmed: 'Confirmed', invalidated: 'Invalidated', expired: 'Expired', abandoned: 'Abandoned'
})
const RESOLVED_LABEL = Object.freeze({
  confirmed: 'Confirmed', invalidated: 'Invalidated', expired: 'Expired', abandoned: 'Abandoned',
  answered: 'Answered', reviewed: 'Reviewed', cancelled: 'Cancelled', achieved: 'Achieved',
  executed: 'Executed', recorded: 'Recorded'
})
const KIND_NOUN = Object.freeze({
  objective: 'Objective', thesis: 'Thesis', question: 'Question', watch_item: 'Event', plan: 'Paper plan'
})
const INPUT_STATUS = Object.freeze({
  available: { label: 'Connected', className: 'tl-tag tl-tag--sim', title: 'Used in this agent\'s research today' },
  ready: { label: 'Ready', className: 'tl-tag tl-tag--sim', title: 'Served by Alpha Engine now; the agent starts citing it at its first research session' },
  planned: { label: 'Not connected yet', className: 'tl-tag', title: 'Planned input' }
})
const RELATION = Object.freeze({ supports: 'supports', contradicts: 'contradicts', informs: 'informs' })
const RUN_STATUS = Object.freeze({
  completed: null, skipped: 'Nothing due; no research run', failed: 'Session failed; it retries next session',
  budget_blocked: 'Paused: monthly research budget reached'
})
const CADENCE = Object.freeze({ weekly: 'Reviewed weekly', monthly: 'Reviewed monthly', quarterly: 'Reviewed quarterly' })

function Empty({ children, testId }) {
  return <p className="tl-compact-empty" data-testid={testId}>{children}</p>
}

function Panel({ title, count = null, testId, children }) {
  return (
    <section className="tl-research-panel" data-testid={testId} aria-label={title}>
      <h3 className="tl-research-panel__title">
        {title}
        {count != null && <span className="tl-count">{count}</span>}
      </h3>
      {children}
    </section>
  )
}

function Methodology({ methodology, voice = null }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="tl-research-method" data-testid="research-methodology">
      <p className="tl-research-method__lead">
        <strong>{methodology.name}.</strong> {methodology.approach}
      </p>
      <p className="tl-small tl-muted">
        {methodology.mentalityLabel} · horizon {methodology.horizonLabel} · {methodology.reviewCadence} · at most {methodology.turnoverPerMonth} position changes a month
      </p>
      {voice && (
        <div className="tl-research-voice" data-testid="research-voice">
          <p><em>“{voice.perspective}”</em></p>
          <p className="tl-small"><strong>Expertise:</strong> {voice.expertise.join(' · ')}</p>
          <p className="tl-small tl-muted"><strong>Writes:</strong> {voice.style}</p>
          <p className="tl-small tl-muted"><strong>Watches for in itself:</strong> {voice.watchFor}</p>
        </div>
      )}
      <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        {open ? 'Hide how this agent works' : 'How this agent works'}
      </button>
      {open && (
        <div className="tl-research-method__detail" data-testid="research-methodology-detail">
          <div>
            <h4>Method</h4>
            <ol>{methodology.method.map(step => <li key={step}>{step}</li>)}</ol>
          </div>
          <div>
            <h4>Wakes when</h4>
            <ul>{methodology.wakeConditions.map(w => <li key={w}>{w}</li>)}</ul>
            <h4>A thesis must include</h4>
            <ul>{methodology.thesisRequires.map(t => <li key={t}>{t}</li>)}</ul>
          </div>
          <div>
            <h4>Research inputs</h4>
            <ul className="tl-research-inputs">
              {methodology.inputs.map(input => (
                <li key={input.id}>
                  {input.label}
                  <span className={INPUT_STATUS[input.status]?.className ?? 'tl-tag'} title={INPUT_STATUS[input.status]?.title}>
                    {INPUT_STATUS[input.status]?.label ?? 'Not connected yet'}
                  </span>
                </li>
              ))}
            </ul>
            {methodology.inputs.some(i => i.status === 'ready') && (
              <p className="tl-small">
                <Link to="/alpha-engine/evidence">See the Alpha Engine evidence</Link> this agent can cite.
              </p>
            )}
            <h4>Self-evaluation</h4>
            <p className="tl-small">{methodology.selfEvaluation}</p>
          </div>
        </div>
      )}
    </div>
  )
}

function Conviction({ value }) {
  if (value == null) return null
  return <span className="tl-small tl-muted" title="Self-reported and uncalibrated">conviction {Math.round(value * 100)}% (uncalibrated)</span>
}

function EvidenceLine({ evidence, challenges }) {
  const parts = []
  if (evidence?.supports) parts.push(`${evidence.supports} supporting`)
  if (evidence?.contradicts) parts.push(`${evidence.contradicts} contradicting`)
  if (challenges) parts.push(`challenged ${challenges}×`)
  return parts.length ? <span className="tl-small tl-muted">{parts.join(' · ')}</span> : null
}

function Citation({ c }) {
  const label = c.url
    ? <a href={c.url} target="_blank" rel="noopener noreferrer">{c.title}</a>
    : c.sourceKind === 'engine' ? <Link to="/alpha-engine/evidence">{c.title}</Link> : c.title
  return (
    <li>
      <EvidenceChip evidenceClass={c.evidenceClass} />{' '}
      <span className="tl-small">{label}</span>
      <span className="tl-small tl-muted"> · {RELATION[c.relation] ?? c.relation} · {sessionDate(c.session)}</span>
    </li>
  )
}

const GRADE = Object.freeze({ pass: 'Passed', fail: 'Missed', void: 'Not gradeable' })
const usd = v => '$' + Number(v).toFixed(2)
/** A machine-checkable expectation and Alpha Engine's independent grade of it. */
function CheckLine({ check, grade }) {
  if (!check) return null
  return (
    <span className="tl-small tl-muted" data-testid="research-check">
      Graded by Alpha Engine: {check.symbol} close {check.horizonSessions} sessions after {sessionDate(check.anchorSession)} within {usd(check.lower)}–{usd(check.upper)}
      {' · '}{grade ? <strong>{GRADE[grade.result] ?? grade.result}{grade.observedClose != null ? ` (closed ${usd(grade.observedClose)})` : ''}</strong> : 'awaiting result'}
    </span>
  )
}

function Findings({ findings, name }) {
  return (
    <div className="tl-research-findings" data-testid="research-findings">
      <h3 className="tl-research-panel__title">Published findings <span className="tl-count">{findings.length}</span></h3>
      {findings.length === 0
        ? <Empty testId="research-findings-empty">{name} has not published a finding yet. Findings must cite evidence and state their limits.</Empty>
        : (
          <ul className="tl-research-findings__list">
            {findings.map(f => (
              <li key={f.id} className={`tl-research-finding${f.body.corrections?.length ? ' tl-research-finding--corrected' : ''}`}>
                <p className="tl-small tl-muted">
                  {sessionDate(f.openedSession)}{f.symbol ? ` · ${f.symbol}` : ''}
                  {f.relatesTo ? ` · ${f.relatesTo.kind === 'question' ? 'answers' : 'on'} “${f.relatesTo.title}”` : ''}
                </p>
                <Corrections corrections={f.body.corrections} />
                <p className="tl-research-finding__claim">{f.body.corrections?.length ? <span className="tl-small tl-muted">Original claim: </span> : null}{f.body.claim}</p>
                <p className="tl-small">{f.body.basis}</p>
                {f.body.limitations?.length > 0 && (
                  <p className="tl-small tl-muted">Limits: {f.body.limitations.join(' ')}</p>
                )}
                {f.citations?.length > 0 && <ul className="tl-research-citations">{f.citations.map((c, i) => <Citation key={i} c={c} />)}</ul>}
              </li>
            ))}
          </ul>
        )}
    </div>
  )
}

function LastSession({ run, latest, budget, name }) {
  if (!run && !budget) return null
  const note = latest && latest.session !== run?.session ? RUN_STATUS[latest.status] : null
  return (
    <div className="tl-research-session" data-testid="research-last-session">
      {note && <p className="tl-small tl-muted" data-testid="research-latest-run">{sessionDate(latest.session)}: {note}</p>}
      {run
        ? (
          <>
            <p className="tl-small tl-muted">
              Last research session {sessionDate(run.session)} · {run.evidenceCount} evidence items reviewed · {run.changes.length} {run.changes.length === 1 ? 'change' : 'changes'}
              {run.refused ? ` · ${run.refused} proposal${run.refused === 1 ? '' : 's'} refused for missing evidence or rules` : ''}
            </p>
            {run.summary && <p>{run.summary}</p>}
            <Investigation item={run.investigation} />
          </>
        )
        : <p className="tl-small tl-muted">{name} has not run a research session yet.</p>}
      {budget && budget.usedPct != null && (
        <p className="tl-small tl-muted" data-testid="research-budget">
          Research budget: {budget.usedPct}% of this month's allowance used · {budget.sessions} {budget.sessions === 1 ? 'session' : 'sessions'}
          {budget.enabled ? '' : ' · scheduled research is off'}
        </p>
      )}
    </div>
  )
}

/** Where the agent is going: methodology, objectives, theses, upcoming events, plans and its own record. */
export default function ProfileResearchOutlook({ handle, displayName }) {
  const [state, setState] = useState({ status: 'loading', data: null })

  useEffect(() => {
    // Parents key this component by handle, so each handle starts in the loading state.
    let alive = true
    // The outlook is additive: any failure hides it and never breaks the profile page.
    Promise.resolve()
      .then(() => loadProfileResearch(handle))
      .then(data => {
        if (!alive) return
        setState(data?.methodology ? { status: 'ready', data } : { status: 'unavailable', data: null })
      })
      .catch(() => { if (alive) setState({ status: 'unavailable', data: null }) })
    return () => { alive = false }
  }, [handle])

  if (state.status === 'unavailable') return null
  if (state.status === 'loading') {
    return (
      <section className="tl-card-shell" aria-label="Research outlook" aria-busy="true">
        <h2 className="tl-section-title">Research outlook</h2>
        <p className="tl-small tl-muted" role="status">Loading research outlook…</p>
      </section>
    )
  }

  const d = state.data
  const name = displayName || d.methodology?.name || 'This agent'
  const latestEval = d.latestEvaluation

  return (
    <section className="tl-card-shell tl-research-outlook" data-testid="section-research-outlook" aria-label="Research outlook">
      <header className="tl-research-outlook__header">
        <h2 className="tl-section-title">Research outlook</h2>
        <span className="tl-tag tl-tag--sim" data-testid="research-mentality">{d.methodology.mentalityLabel}</span>
        <span className="tl-small tl-muted">as of {sessionDate(d.asOfSession, { year: true })}</span>
      </header>

      <div className="tl-research-stance" data-testid="research-stance">
        {d.outlook
          ? (
            <>
              <p>{d.outlook.body.stance}</p>
              <p className="tl-small tl-muted">
                {d.outlook.body.posture ? `${d.outlook.body.posture} · ` : ''}Published {sessionDate(d.outlook.openedSession)}
              </p>
            </>
          )
          : <p className="tl-small tl-muted">{name} has not published an outlook yet. The first one comes from its first scheduled review.</p>}
      </div>

      {d.horizonOutlooks?.length > 0 && (
        <div className="tl-research-horizons" data-testid="research-horizons">
          {d.horizonOutlooks.map(h => <HorizonOutlook key={h.horizon} item={h} />)}
        </div>
      )}

      <LastSession run={d.lastSession} latest={d.recentRuns?.[0]} budget={d.budget} name={name} />

      <Methodology methodology={d.methodology} voice={d.voice} />

      {d.findings && <Findings findings={d.findings} name={name} />}
      {d.experiments?.length > 0 && (
        <div className="tl-research-experiments" data-testid="research-experiments">
          <h3 className="tl-research-panel__title">Commissioned experiments <span className="tl-count">{d.experiments.length}</span></h3>
          <p className="tl-small tl-muted">Tests {name} asked Alpha Engine's laboratory to run. Each is pre-registered before it runs and never uses the holdout period.</p>
          {d.experiments.map(x => <Experiment key={x.id} item={x} />)}
        </div>
      )}
      {(d.relationships?.length > 0 || d.requests?.length > 0) && (
        <div className="tl-research-debates" data-testid="research-collaboration">
          <h3 className="tl-research-panel__title">Working with the other agents</h3>
          <Relationships items={d.relationships} />
          {d.requests?.map(r => <PeerRequest key={r.questionId} item={r} />)}
        </div>
      )}
      <ResearchHistory handle={handle} name={name} />
      {d.debates?.length > 0 && (
        <div className="tl-research-debates" data-testid="research-debates">
          <h3 className="tl-research-panel__title">Debates <span className="tl-count">{d.debates.length}</span></h3>
          {d.debates.map(t => <DebateThread key={t.challengeId} thread={t} />)}
        </div>
      )}
      {d.expectations?.length > 0 && (
        <div className="tl-research-expectations" data-testid="research-expectations">
          <h3 className="tl-research-panel__title">Expectations and how they turned out <span className="tl-count">{d.expectations.length}</span></h3>
          {d.expectations.map(x => <ExpectationResult key={x.id} item={x} />)}
        </div>
      )}

      <div className="tl-research-grid">
        <Panel title="Standing objectives" count={d.objectives.length} testId="research-objectives">
          {d.objectives.length === 0
            ? <Empty testId="research-objectives-empty">No standing objectives yet.</Empty>
            : (
              <ul className="tl-research-list">
                {d.objectives.map(o => (
                  <li key={o.id}>
                    <strong>{o.title}</strong>
                    <span>{o.body.question}</span>
                    <span className="tl-small tl-muted">
                      {CADENCE[o.body.reviewCadence] || ''}{o.status === 'paused' ? ' · paused' : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
        </Panel>

        <Panel title="Theses" count={d.theses.length} testId="research-theses">
          {d.theses.length === 0
            ? <Empty testId="research-theses-empty">No theses yet. Theses appear as {name} researches its objectives.</Empty>
            : (
              <ul className="tl-research-list">
                {d.theses.map(t => (
                  <li key={t.id}>
                    <span>
                      <span className="tl-tag">{THESIS_STATUS[t.status] || t.status}</span>{' '}
                      {t.symbol && <strong>{t.symbol} </strong>}{t.title}
                    </span>
                    <span>{t.body.statement}</span>
                    {t.body.invalidationConditions?.length > 0 && (
                      <span className="tl-small">Would change its mind: {t.body.invalidationConditions[0]}</span>
                    )}
                    <span className="tl-research-meta">
                      <Conviction value={t.body.conviction} />
                      <EvidenceLine evidence={t.evidence} challenges={t.challenges} />
                      {t.dueSession && <span className="tl-small tl-muted">next review {sessionDate(t.dueSession)}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
        </Panel>

        <Panel title="Coming up" count={d.upcoming.length} testId="research-upcoming">
          {d.upcoming.length === 0
            ? <Empty testId="research-upcoming-empty">Nothing scheduled yet.</Empty>
            : (
              <ul className="tl-research-list">
                {d.upcoming.map(w => (
                  <li key={w.id}>
                    <span>
                      <strong>{w.eventDate ? sessionDate(w.eventDate) : 'Date open'}</strong>{' '}
                      {w.eventDateBasis === 'estimated' && <span className="tl-tag tl-tag--warn" title="Estimated from past reports; not confirmed by the company">Estimated</span>}{' '}
                      {w.title}
                    </span>
                    {w.body.expectation && <span className="tl-small">Expects: {w.body.expectation}</span>}
                    {w.body.plannedResponse && <span className="tl-small tl-muted">Then: {w.body.plannedResponse}</span>}
                    <CheckLine check={w.body.check} grade={w.body.grade} />
                  </li>
                ))}
              </ul>
            )}
        </Panel>

        <Panel title="Open questions" count={d.questions.length} testId="research-questions">
          {d.questions.length === 0
            ? <Empty testId="research-questions-empty">No open questions.</Empty>
            : (
              <ul className="tl-research-list">
                {d.questions.map(q => (
                  <li key={q.id}>
                    <span>{q.body.question}</span>
                    <span className="tl-small tl-muted">
                      {q.status === 'investigating' ? 'Investigating' : 'Open'}{q.dueSession ? ` · due ${sessionDate(q.dueSession)}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
        </Panel>

        <Panel title="Paper plans" count={d.plans.length} testId="research-plans">
          {d.plans.length === 0
            ? <Empty testId="research-plans-empty">No armed plans. Trades follow from plans written in advance.</Empty>
            : (
              <ul className="tl-research-list">
                {d.plans.map(p => (
                  <li key={p.id}>
                    <span>If {p.body.condition}, {p.body.action} {p.body.sizePctOfCapital}% of capital{p.symbol ? ` in ${p.symbol}` : ''}</span>
                    <span className="tl-small tl-muted">{p.status === 'triggered' ? 'Triggered' : 'Armed'} · expires {sessionDate(p.body.expiresSession)} · paper simulation only</span>
                  </li>
                ))}
              </ul>
            )}
        </Panel>

        <Panel title="Accountability" testId="research-accountability">
          {latestEval
            ? (
              <SelfEvaluation item={latestEval} />
            )
            : <Empty testId="research-evaluation-empty">No self-evaluation yet. {d.methodology.selfEvaluation}</Empty>}
          {d.resolved.length > 0 && (
            <ul className="tl-research-list" data-testid="research-resolved">
              {d.resolved.map(r => (
                <li key={r.id}>
                  <span><span className="tl-tag">{RESOLVED_LABEL[r.status] || r.status}</span> {KIND_NOUN[r.kind] || ''}: {r.title}</span>
                  <span className="tl-small tl-muted">{sessionDate(r.closedSession)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {d.activity.length > 0 && (
        <div className="tl-research-activity" data-testid="research-activity">
          <h3 className="tl-research-panel__title">Recent research</h3>
          <ul className="tl-research-list">
            {d.activity.slice(0, 6).map(a => (
              <li key={`${a.entryId}-${a.revision}`}>
                <span>{name} {a.label}: {a.symbol ? `${a.symbol} · ` : ''}{a.title}</span>
                <span className="tl-small tl-muted">{sessionDate(a.session)}{a.actor === 'mandate' ? ' · from methodology' : a.actor === 'system' ? ' · automatic' : ''}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
