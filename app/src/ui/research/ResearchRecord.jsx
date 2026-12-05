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
  contradiction: 'to resolve conflicting evidence', peer_view: 'comparing with another agent', question: 'an open question', new_question: 'a new question' })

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
