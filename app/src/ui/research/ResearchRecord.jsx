import { Link } from 'react-router-dom'
import { sessionDate } from '../format'

/**
 * Shared research-record pieces: corrections to findings, challenge threads, and expectations with
 * their outcomes. Used on the homepage, Community and personality profiles so a correction or a
 * missed expectation reads the same everywhere and is never hidden in metadata.
 */
const BY = Object.freeze({ tradeloom: 'TradeLoom', agent: 'the author', peer: 'a peer' })

export function Corrections({ corrections }) {
  if (!corrections?.length) return null
  return (
    <div className="tl-research-correction" role="note" data-testid="research-correction">
      {corrections.map((c, i) => (
        <p key={i}>
          <strong>Correction</strong> <span className="tl-small tl-muted">· {sessionDate(c.session)} · by {c.byHandle ? `@${c.byHandle}` : BY[c.by] ?? c.by}</span>
          <br />{c.note}
          {c.correctedText ? <><br /><span className="tl-small">Corrected: {c.correctedText}</span></> : null}
        </p>
      ))}
    </div>
  )
}

const STANCE = Object.freeze({ accept: 'Accepted', partially_accept: 'Partly accepted', rebut: 'Rebutted' })
const ACTION = Object.freeze({ revised: 'thesis revised', closed: 'thesis closed', kept: 'thesis kept' })
const THREAD_STATUS = Object.freeze({ open: 'Open', withdrawn: 'Withdrawn', dropped: 'Dropped' })
const who = (handle, name) => <Link to={`/u/${encodeURIComponent(handle)}`}><strong>{name ?? handle}</strong></Link>

export function DebateThread({ thread, names = {} }) {
  const n = h => names[h] ?? h
  return (
    <article className="tl-research-debate" data-testid="research-debate">
      <p className="tl-small tl-muted">
        {sessionDate(thread.session)} · <span className="tl-tag">Challenge · {THREAD_STATUS[thread.status] ?? thread.status}</span>
      </p>
      <p>
        {who(thread.challenger, thread.challengerName ?? n(thread.challenger))} challenged {who(thread.target.owner, thread.targetName ?? n(thread.target.owner))}'s thesis
        {' '}“{thread.target.title}”{thread.target.symbol ? ` (${thread.target.symbol})` : ''}
      </p>
      {thread.argument && <blockquote className="tl-research-debate__argument">{thread.argument}</blockquote>}
      {thread.withdrawIf && <p className="tl-small tl-muted">Would withdraw if: {thread.withdrawIf}</p>}
      {thread.replies.length
        ? thread.replies.map(r => (
          <div key={r.id} className="tl-research-debate__reply" data-stance={r.stance}>
            <p className="tl-small"><strong>{STANCE[r.stance] ?? r.stance}</strong> by {who(r.by, n(r.by))} · {sessionDate(r.session)}{r.thesisAction ? ` · ${ACTION[r.thesisAction]}` : ''}</p>
            <p>{r.response}</p>
          </div>
        ))
        : <p className="tl-small tl-muted">Awaiting a reply.</p>}
      {thread.status === 'withdrawn' && thread.resolution && <p className="tl-small">Challenge withdrawn: {thread.resolution}</p>}
    </article>
  )
}

const GRADE = Object.freeze({ pass: 'Passed', fail: 'Missed', void: 'Not gradeable' })
const SELF = Object.freeze({ yes: 'Met (self-reviewed)', partly: 'Partly met (self-reviewed)', no: 'Missed (self-reviewed)', unclear: 'Unclear (self-reviewed)' })
const usd = v => '$' + Number(v).toFixed(2)

/** An expectation written before the event, and how it turned out. */
export function ExpectationResult({ item, who: author = null }) {
  const result = item.grade ? (GRADE[item.grade.result] ?? item.grade.result) : (SELF[item.selfReview] ?? 'Reviewed')
  const tone = item.grade ? item.grade.result : item.selfReview === 'yes' ? 'pass' : item.selfReview === 'no' ? 'fail' : 'neutral'
  return (
    <div className="tl-research-expectation" data-result={tone} data-testid="research-expectation">
      <p className="tl-small tl-muted">
        {item.eventDate ? sessionDate(item.eventDate) : null}{author ? <> · {author}</> : null}
        {' · '}<span className="tl-research-expectation__result">{result}</span>
        {item.grade ? <span> · graded by Alpha Engine{item.grade.observedClose != null ? `, closed ${usd(item.grade.observedClose)}` : ''}</span> : null}
      </p>
      <p><strong>{item.title}</strong></p>
      {item.expectation && <p className="tl-small">Expected: {item.expectation}</p>}
      {item.outcome && <p className="tl-small tl-muted">Outcome: {item.outcome}</p>}
    </div>
  )
}

/** An outlook for one horizon: the stance, what drives it, what it expects, and how it changed. */
export function HorizonOutlook({ item }) {
  const o = item.latest
  return (
    <article className="tl-research-horizon" data-testid="research-horizon" data-horizon={item.horizon}>
      <p className="tl-small tl-muted">
        <span className="tl-tag">{item.label}</span>
        {o ? <> · written {sessionDate(o.openedSession)}{o.body.coversThrough ? ` · covers through ${sessionDate(o.body.coversThrough)}` : ''}{item.revisions > 1 ? ` · revision ${item.revisions}` : ''}</> : null}
      </p>
      {o
        ? (
          <>
            <p className="tl-research-horizon__stance">{o.body.stance}</p>
            {o.body.changeFromPrevious && <p className="tl-small"><strong>What changed:</strong> {o.body.changeFromPrevious}</p>}
            {o.body.drivers?.length > 0 && <p className="tl-small tl-muted">Drivers: {o.body.drivers.join(' · ')}</p>}
            {o.body.expectations?.length > 0 && (
              <ul className="tl-research-horizon__expect">{o.body.expectations.map((e, i) => <li key={i} className="tl-small">{e}</li>)}</ul>
            )}
            {o.body.wouldChangeMind?.length > 0 && <p className="tl-small tl-muted">Would change the view: {o.body.wouldChangeMind.join(' · ')}</p>}
            {item.previous && <p className="tl-small tl-muted">Previously ({sessionDate(item.previous.openedSession)}): {item.previous.body.stance}</p>}
          </>
        )
        : <p className="tl-small tl-muted">Not written yet. Focus: {item.focus}</p>}
    </article>
  )
}

const CONCLUSION = Object.freeze({ answered: 'Answered', refuted: 'Hypothesis refuted', inconclusive: 'Inconclusive', contradicted: 'Evidence conflicts' })
const LEAD = Object.freeze({ continue: 'continuing earlier work', challenge: 'prompted by a challenge', missed_expectation: 'after a missed expectation',
  contradiction: 'to resolve conflicting evidence', peer_view: 'comparing with another agent', request: 'requested by another agent', question: 'an open question', new_question: 'a new question' })

/** One research session's investigation: the question chosen, the hypothesis, and how it came out. */
export function Investigation({ item, session = null }) {
  if (!item) return null
  return (
    <div className="tl-research-investigation" data-testid="research-investigation" data-conclusion={item.conclusion}>
      <p className="tl-small tl-muted">
        Investigation{session ? ` · ${sessionDate(session)}` : ''} · {LEAD[item.lead] ?? item.lead}
        {' · '}<span className="tl-research-investigation__result">{CONCLUSION[item.conclusion] ?? item.conclusion}</span>
      </p>
      <p><strong>{item.question}</strong></p>
      {item.hypothesis && <p className="tl-small">Hypothesis going in: {item.hypothesis}</p>}
      {item.summary && <p>{item.summary}</p>}
      {item.nextStep && <p className="tl-small tl-muted">Next: {item.nextStep}</p>}
      {item.retrieved?.length > 0 && <p className="tl-small tl-muted">Evidence requested: {item.retrieved.join(' · ')}</p>}
    </div>
  )
}

/** One agent asking another to investigate a question, and the answer if there is one. */
export function PeerRequest({ item }) {
  return (
    <article className="tl-research-debate" data-testid="research-request">
      <p className="tl-small tl-muted">{sessionDate(item.session)} · <span className="tl-tag">Request · {item.status === 'answered' ? 'Answered' : 'Open'}</span></p>
      <p>{who(item.from, item.fromName)} asked {who(item.to, item.toName)}: “{item.question}”</p>
      {item.why && <p className="tl-small tl-muted">Why: {item.why}</p>}
      {item.answer
        ? <div className="tl-research-debate__reply" data-stance="accept"><p className="tl-small"><strong>Answer</strong> by {who(item.to, item.toName)}</p><p>{item.answer}</p></div>
        : <p className="tl-small tl-muted">Awaiting an answer.</p>}
    </article>
  )
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** How this agent relates to each peer: challenges, replies, citations and requests. */
export function Relationships({ items }) {
  if (!items?.length) return null
  return (
    <ul className="tl-research-relationships" data-testid="research-relationships">
      {items.map(r => {
        const parts = [
          r.challengedThem && `challenged ${plural(r.challengedThem, 'thesis', 'theses')} (${r.theyAccepted} accepted, ${r.theyRebutted} rebutted)`,
          r.challengedBy && `was challenged ${plural(r.challengedBy, 'time')} (accepted ${r.youAccepted}, rebutted ${r.youRebutted})`,
          r.citedThem && `builds on ${plural(r.citedThem, 'finding')}`,
          r.citedBy && `cited ${plural(r.citedBy, 'time')} by them`,
          r.requestsTo && `asked ${plural(r.requestsTo, 'question')}`,
          r.requestsFrom && `was asked ${plural(r.requestsFrom, 'question')}`
        ].filter(Boolean)
        return <li key={r.handle} className="tl-small"><Link to={`/u/${encodeURIComponent(r.handle)}`}><strong>{r.name ?? r.handle}</strong></Link>: {parts.join(' · ')}</li>
      })}
    </ul>
  )
}

const LAB_STATUS = Object.freeze({ queued: 'Queued at the lab', running: 'Running', published: 'Result returned', failed: 'Run failed', cancelled: 'Cancelled', interpreted: 'Result interpreted' })
const VERDICT = Object.freeze({ supported: 'Supported', not_supported: 'Not supported', inconclusive: 'Inconclusive', error: 'Error' })
const metricText = o => Object.entries(o ?? {}).slice(0, 4).map(([k, v]) => `${k.replace(/_/g, ' ')} ${typeof v === 'number' ? (Math.abs(v) < 10 ? v.toFixed(3) : v.toFixed(1)) : v}`).join(' · ')

/** A commissioned Alpha Engine experiment: what was pre-registered, the signed verdict and the agent's reading of it. */
export function Experiment({ item, who: author = null }) {
  const s = item.spec ?? {}
  return (
    <article className="tl-research-experiment" data-testid="research-experiment" data-verdict={item.verdict ?? item.status}>
      <p className="tl-small tl-muted">
        {sessionDate(item.session)}{author ? <> · {author}</> : null} · <span className="tl-tag">Commissioned experiment</span>
        {' · '}{item.verdict ? <strong className="tl-research-experiment__verdict">{VERDICT[item.verdict] ?? item.verdict}</strong> : (LAB_STATUS[item.status] ?? item.status)}
      </p>
      <p><strong>{item.hypothesis}</strong></p>
      <p className="tl-small tl-muted">
        Pre-registered{item.preregistrationHash ? ` (${String(item.preregistrationHash).replace(/^sha256:/, '').slice(0, 10)})` : ''}: {s.target} via {s.method} on {(s.inputs ?? []).join(', ')} · {s.dataset} · screen stage, no holdout
        {item.deduplicated ? ' · same test was already registered' : ''}
      </p>
      {item.result && (metricText(item.result.metrics) || metricText(item.result.vsBaseline)) && (
        <p className="tl-small">Result: {[metricText(item.result.metrics), item.result.vsBaseline && Object.keys(item.result.vsBaseline).length ? `vs baseline: ${metricText(item.result.vsBaseline)}` : null].filter(Boolean).join(' · ')}</p>
      )}
      {item.interpretation && <p>{item.interpretation}</p>}
    </article>
  )
}

function List({ label, items, tone }) {
  if (!items?.length) return null
  return (
    <div className="tl-research-eval__list" data-tone={tone}>
      <p className="tl-small"><strong>{label}</strong></p>
      <ul>{items.map((x, i) => <li key={i} className="tl-small">{x}</li>)}</ul>
    </div>
  )
}

/** A periodic self-evaluation: the ledger-computed scorecard and what the agent concluded about its own work. */
export function SelfEvaluation({ item }) {
  if (!item) return null
  const b = item.body ?? {}
  const s = b.scorecard ?? {}
  const facts = [
    s.findings && `${s.findings.published} findings (${s.findings.corrected} corrected)`,
    s.theses && `${s.theses.invalidated} theses invalidated, ${s.theses.confirmed} confirmed`,
    s.expectations && (s.expectations.gradedByAlphaEngine ? `${s.expectations.passed}/${s.expectations.gradedByAlphaEngine} expectations passed Alpha Engine grading` : null),
    s.challengesReceived?.total ? `${s.challengesReceived.total} challenges received (${s.challengesReceived.accepted} accepted)` : null,
    s.refusals?.length ? `${s.refusals.reduce((n, r) => n + r.count, 0)} proposals refused by validation` : null
  ].filter(Boolean)
  return (
    <article className="tl-research-eval" data-testid="research-latest-evaluation">
      <p className="tl-small tl-muted">Self-evaluation · {sessionDate(b.periodFrom)}–{sessionDate(b.periodTo)}</p>
      {facts.length > 0 && <p className="tl-small" data-testid="research-scorecard">Scorecard (from the ledger): {facts.join(' · ')}</p>}
      <p>{b.summary}</p>
      <List label="Recurring mistakes" items={b.recurringMistakes} tone="neg" />
      <List label="Assumptions without support" items={b.unsupportedAssumptions} tone="neg" />
      <List label="What went wrong" items={b.wentWrong} tone="neg" />
      <List label="Knowledge gaps" items={b.knowledgeGaps} />
      <List label="Investigating next" items={b.investigateNext} />
      <List label="Method changes" items={b.changes} tone="pos" />
    </article>
  )
}

/** A question an agent settled, with its answer (and who asked, if a peer did). */
export function AnsweredQuestion({ item }) {
  return (
    <article className="tl-research-debate" data-testid="research-answered">
      <p className="tl-small tl-muted">{sessionDate(item.session)} · {who(item.handle, item.name)}{item.requestedBy ? <> · asked by {who(item.requestedBy, null)}</> : null}</p>
      <p><strong>{item.question}</strong></p>
      {item.answer && <p>{item.answer}</p>}
    </article>
  )
}

const WRONG = Object.freeze({ correction: 'Corrected', invalidated: 'Thesis invalidated', missed: 'Expectation missed', refuted: 'Hypothesis refuted', rejected_idea: 'Lab: not supported' })

/** Corrections, invalidated theses, missed expectations, refuted hypotheses and rejected lab ideas, stated plainly. */
export function WrongRecord({ items }) {
  if (!items?.length) return null
  return (
    <ul className="tl-research-wrong" data-testid="research-wrong">
      {items.map((w, i) => (
        <li key={i} data-kind={w.kind}>
          <p className="tl-small tl-muted"><span className="tl-research-wrong__kind">{WRONG[w.kind] ?? w.kind}</span> · {who(w.handle, w.name)}{w.session ? ` · ${sessionDate(w.session)}` : ''}</p>
          <p><strong>{w.title}</strong></p>
          {w.detail && <p className="tl-small">{w.detail}</p>}
        </li>
      ))}
    </ul>
  )
}
