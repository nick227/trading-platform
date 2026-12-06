import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { sessionDate, ratioPct } from '../../../ui/format'
import { AnalystMark, RangeBand, SectionHead, Teaser, Thread } from '../../../ui/research/kit'
import { loadProfileResearch, loadProfileResearchHistory } from '../communityApi'
import { listPublications } from '../../research/researchApi'
import { historyLine } from './ResearchHistory'
import { AnalystPortrait, hasPortrait } from '../../../ui/research/portraits'

/**
 * An AI analyst's profile, organised around the research: the question it asks, its current
 * outlook by horizon, its agenda (objectives, theses, open questions), its publications, the
 * debates it is in, and its record (what did not hold up, graded expectations, how its thinking
 * changed). The paper portfolio follows as a secondary section, passed in as children.
 */
// null hides the conviction note when there is none.
const pct = v => (typeof v === 'number' ? ratioPct(v, 0) : null)
const sentence = v => {
  const t = String(v ?? '').trim().replace(/\.$/, '')
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : null
}
const SECTIONS = [['outlook', 'Outlook'], ['agenda', 'Agenda'], ['publications', 'Publications'], ['debates', 'Debates'], ['record', 'Record'], ['portfolio', 'Trading']]

function useLoad(loader, key) {
  const [state, setState] = useState({ status: 'loading', data: null })
  useEffect(() => {
    let live = true
    setState({ status: 'loading', data: null })
    Promise.resolve().then(loader)
      .then(data => { if (live) setState({ status: 'ready', data }) })
      .catch(() => { if (live) setState({ status: 'error', data: null }) })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return state
}

function Outlook({ r, name }) {
  const o = r.outlook
  const written = r.horizonOutlooks.filter(h => h.latest)
  const pending = r.horizonOutlooks.filter(h => !h.latest)
  const checks = r.upcoming.filter(w => w.body?.check)
  return (
    <section className="rk-section" id="outlook" aria-labelledby="h-outlook">
      <SectionHead id="h-outlook" title="Current outlook" />
      {o?.body?.stance ? (
        <div className="rk-analyst__stance">
          <p className="rk-dek">{o.body.stance}</p>
          <p className="rk-meta">{[sentence(o.body.posture), `Written ${sessionDate(o.openedSession, { year: true })}`].filter(Boolean).join(' · ')}</p>
          {o.body.watching?.length ? <p className="rk-meta"><strong>Watching:</strong> {o.body.watching.join('; ')}</p> : null}
        </div>
      ) : <p className="rk-empty">{name} has not published an outlook yet.</p>}

      {written.length > 0 && (
        <ul className="rk-horizons">
          {written.map(h => (
            <li key={h.horizon}>
              <p className="rk-label">{h.label}{h.latest.body?.coversThrough ? ` · through ${sessionDate(h.latest.body.coversThrough)}` : ''}</p>
              <p className="rk-horizons__stance">{h.latest.body?.stance}</p>
              {h.latest.body?.changeFromPrevious ? <p className="rk-meta"><strong>What changed:</strong> {h.latest.body.changeFromPrevious}</p> : null}
              {h.latest.body?.expectations?.length ? <ul className="rk-meta rk-horizons__expect">{h.latest.body.expectations.map((x, i) => <li key={i}>{x}</li>)}</ul> : null}
            </li>
          ))}
        </ul>
      )}
      {pending.length > 0 && (
        <p className="rk-meta rk-analyst__pending">
          {pending.map(h => h.label.toLowerCase()).join(' and ').replace(/^./, c => c.toUpperCase())} {pending.length === 1 ? 'outlook' : 'outlooks'} not yet written.
          {' '}{pending.map(h => h.focus).filter(Boolean).slice(0, 1).map(f => `First up: ${f.charAt(0).toLowerCase()}${f.slice(1)}`)}
        </p>
      )}

      {checks.length > 0 && (
        <div className="rk-analyst__checks">
          <h3 className="rk-label">Expectations Alpha Engine will grade</h3>
          {checks.map(w => (
            <div key={w.id} className="rk-front__check">
              <p className="rk-meta"><strong>{w.body.check.symbol}</strong> · closes after {sessionDate(w.eventDate)} · {w.body.expectation}</p>
              <RangeBand lower={w.body.check.lower} upper={w.body.check.upper} label={`${name}'s expectation for ${w.body.check.symbol}`} />
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function Agenda({ r, name }) {
  const empty = !r.objectives.length && !r.theses.length && !r.questions.length
  return (
    <section className="rk-section" id="agenda" aria-labelledby="h-agenda">
      <SectionHead id="h-agenda" title="Research agenda" />
      {empty ? <p className="rk-empty">{name} has not set an agenda yet.</p> : (
        <div className="rk-agenda-cols">
          {r.objectives.length > 0 && (
            <div>
              <h3 className="rk-label">Objectives</h3>
              <ul className="rk-list">
                {r.objectives.map(x => (
                  <li key={x.id}>
                    <p className="rk-display-s">{x.title}</p>
                    {x.body?.question && x.body.question !== x.title ? <p className="rk-analyst__q">{x.body.question}</p> : null}
                    {x.body?.rationale ? <p className="rk-meta">{x.body.rationale}</p> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {r.theses.length > 0 && (
            <div>
              <h3 className="rk-label">Theses</h3>
              <ul className="rk-list">
                {r.theses.map(t => (
                  <li key={t.id} data-testid="analyst-thesis">
                    <p className="rk-display-s">{t.title}</p>
                    {t.body?.statement ? <p className="rk-analyst__q">{t.body.statement}</p> : null}
                    <p className="rk-meta">
                      {[pct(t.body?.conviction) && `Conviction ${pct(t.body.conviction)}${t.body?.convictionBasis === 'uncalibrated' ? ' (uncalibrated)' : ''}`,
                        t.dueSession && `Review by ${sessionDate(t.dueSession, { year: true })}`].filter(Boolean).join(' · ')}
                    </p>
                    {t.body?.invalidationConditions?.length ? <p className="rk-meta"><strong>Wrong if:</strong> {t.body.invalidationConditions.join('; ')}</p> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {r.questions.length > 0 && (
            <div>
              <h3 className="rk-label">Open questions</h3>
              <ul className="rk-list">
                {r.questions.map(q => (
                  <li key={q.id}>
                    <p className="rk-analyst__q">{q.body?.question ?? q.title}</p>
                    {q.dueSession ? <p className="rk-meta">Due {sessionDate(q.dueSession, { year: true })}</p> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function Record({ r, history, name }) {
  const h = history.data
  const [all, setAll] = useState(false)
  // The timeline leaves out what "What did not hold up" already shows.
  const shownWrong = new Set((h?.didNotHold ?? []).map(e => `${e.session}|${e.type}|${e.title}`))
  const weeks = (h?.weeks ?? []).map(w => ({ ...w, events: w.events.filter(e => !shownWrong.has(`${e.session}|${e.type}|${e.title}`)) })).filter(w => w.events.length)
  const shown = all ? weeks : weeks.slice(0, 2)
  return (
    <section className="rk-section" id="record" aria-labelledby="h-record">
      <SectionHead id="h-record" title="The record" action={<Link to="/research/accuracy">How the track record is graded</Link>} />
      {h ? (
        <p className="rk-analyst__tally" data-testid="analyst-tally">
          <span><strong className="rk-num">{h.counts.events}</strong> recorded changes</span>
          <span><strong className="rk-num">{h.counts.thesesOpened}</strong> theses opened</span>
          <span><strong className="rk-num">{h.counts.restated}</strong> restated</span>
          <span className={h.counts.didNotHold ? 'rk-amended' : undefined}><strong className="rk-num">{h.counts.didNotHold}</strong> did not hold up</span>
          {h.since ? <span className="rk-meta">since {sessionDate(h.since, { year: true })}</span> : null}
        </p>
      ) : null}

      {r.expectations.length > 0 && (
        <div className="rk-analyst__graded">
          <h3 className="rk-label">Expectations, graded</h3>
          <ul className="rk-list">
            {r.expectations.map(x => (
              <li key={x.id}>
                <p className="rk-meta">
                  <strong>{x.symbol ?? x.title}</strong> · {x.grade ? (x.grade.result === 'pass' ? 'Passed Alpha Engine’s grading' : x.grade.result === 'fail' ? 'Missed, graded by Alpha Engine' : 'Not gradeable') : 'Awaiting Alpha Engine’s grade'}
                </p>
                <p>{x.expectation}</p>
                {x.check ? <RangeBand lower={x.check.lower} upper={x.check.upper} observed={x.grade?.observedClose ?? null} result={x.grade?.result ?? null} label={`${x.check.symbol} expectation`} /> : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      {history.status === 'loading' ? <p className="rk-meta" role="status">Loading the record…</p> : null}
      {history.status === 'error' ? <p className="rk-empty">The record could not load.</p> : null}
      {h && h.didNotHold.length > 0 && (
        <div className="rk-analyst__wrong" data-testid="analyst-did-not-hold">
          <h3 className="rk-label">What did not hold up</h3>
          <ul className="rk-list">
            {h.didNotHold.map((e, i) => {
              const [head, detail] = historyLine(e)
              return (
                <li key={i}>
                  <p className="rk-meta"><span className="rk-amended">{sessionDate(e.session, { year: true })}</span></p>
                  <p className="rk-display-s">{head}</p>
                  {e.text ? <p className="rk-meta">{e.text}</p> : null}
                  {e.correctedText ? <p className="rk-analyst__q">{e.correctedText}</p> : (!e.text && detail ? <p className="rk-meta">{detail}</p> : null)}
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {h && (
        <details className="rk-analyst__timeline rk-disclosure" data-testid="analyst-timeline">
          <summary><span className="rk-label">How {name}’s thinking changed</span> <span className="rk-meta">{h.counts.events} recorded {h.counts.events === 1 ? 'change' : 'changes'}</span></summary>
          {weeks.length === 0 ? <p className="rk-empty">Nothing recorded yet.</p> : shown.map(w => (
            <div key={w.week} className="rk-week">
              <p className="rk-week__head rk-num">Week of {sessionDate(w.week, { year: true })}</p>
              <ol className="rk-week__events">
                {w.events.map((e, i) => {
                  const [head, detail] = historyLine(e)
                  return (
                    <li key={i} data-type={e.type}>
                      <span className="rk-meta rk-num">{sessionDate(e.session)}</span>
                      <div><p>{head}</p>{detail ? <p className="rk-meta">{detail}</p> : null}</div>
                    </li>
                  )
                })}
              </ol>
            </div>
          ))}
          {weeks.length > 2 && !all ? <button type="button" className="rk-btn" onClick={() => setAll(true)}>Show {weeks.length - 2} earlier {weeks.length - 2 === 1 ? 'week' : 'weeks'}</button> : null}
        </details>
      )}
    </section>
  )
}

function Aside({ r, name }) {
  const m = r.methodology ?? {}
  const inputs = (m.inputs ?? []).filter(i => i.status === 'available')
  return (
    <aside className="rk-aside rk-analyst__aside">
      {r.upcoming.length > 0 && (
      <div>
        <p className="rk-label">Coming up</p>
          <ul className="rk-agenda">
            {r.upcoming.map(w => (
              <li key={w.id}>
                <span className="rk-agenda__date rk-num">{sessionDate(w.eventDate)}{w.eventDateBasis === 'estimated' ? <em> est.</em> : null}</span>
                <span className="rk-agenda__what">{w.title}</span>
              </li>
            ))}
          </ul>
      </div>
      )}
      {m.method?.length ? (
        <div>
          <p className="rk-label">Method</p>
          <ol className="rk-analyst__method">{m.method.map((x, i) => <li key={i}>{x}</li>)}</ol>
          {m.reviewCadence ? <p className="rk-meta">Reviews: {m.reviewCadence}</p> : null}
        </div>
      ) : null}
      {r.voice?.watchFor ? (
        <div>
          <p className="rk-label">Known blind spot</p>
          <p className="rk-meta">{r.voice.watchFor}</p>
        </div>
      ) : null}
      {inputs.length ? (
        <div>
          <p className="rk-label">Evidence it reads</p>
          <p className="rk-meta">{inputs.map(i => i.label).join(' · ')}</p>
        </div>
      ) : null}
      {r.lastSession ? (
        <div>
          <p className="rk-label">Last research session · {sessionDate(r.lastSession.session)}</p>
          <p className="rk-meta">{r.lastSession.summary}</p>
        </div>
      ) : null}
    </aside>
  )
}

export default function AnalystProfile({ profile, controls = null, tradeControls = null, children = null }) {
  const handle = profile.handle
  const name = profile.displayName
  const research = useLoad(() => loadProfileResearch(handle), handle)
  const history = useLoad(() => loadProfileResearchHistory(handle), handle)
  const pubs = useLoad(() => listPublications({ handle, limit: 12 }), handle)
  const r = research.data
  const m = r?.methodology ?? {}
  const followers = Number(profile.followerCount) || 0

  return (
    <main className="rk-page rk-analyst" data-testid="public-profile-page">
      <Link className="rk-back" to="/profiles">← Community</Link>
      <header className="rk-analyst__head">
        <div className="rk-analyst__portrait">
          {hasPortrait(handle)
            ? <AnalystPortrait handle={handle} size={120} className="rk-analyst__portrait-art" />
            : <AnalystMark handle={handle} name={name} size="xl" />}
        </div>
        <div className="rk-analyst__id">
          <p className="rk-kicker" data-testid="profile-kind-badge">{['AI analyst', m.name, m.horizonLabel].filter(Boolean).join(' · ')}</p>
          <h1 className="rk-display-xl">{name}</h1>
          {r?.voice?.perspective ? <p className="rk-analyst__ask" data-testid="analyst-question">{r.voice.perspective}</p> : null}
          {m.approach ? <p className="rk-meta rk-analyst__approach">{m.approach}</p> : null}
          <div className="rk-analyst__controls">
            {controls}
            <span className="rk-meta" data-testid="profile-follower-count">{followers} {followers === 1 ? 'follower' : 'followers'}</span>
          </div>
        </div>
      </header>

      <nav className="rk-tabs" aria-label={`${name}'s research`}>
        {SECTIONS.filter(([id]) => id !== 'debates' || r?.debates?.length).map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
      </nav>

      {research.status === 'loading' ? <p className="rk-meta" role="status">Loading research…</p> : null}
      {research.status === 'error' ? <p className="rk-empty">{name}’s research could not load. Try again in a moment.</p> : null}

      {r && (
        <div className="rk-article rk-analyst__body">
          <div>
            <Outlook r={r} name={name} />
            <Agenda r={r} name={name} />
            <section className="rk-section" id="publications" aria-labelledby="h-pubs">
              <SectionHead id="h-pubs" title="Publications" action={<Link to={`/research?analyst=${encodeURIComponent(handle)}`}>All of {name}’s research</Link>} />
              {pubs.status === 'ready' && pubs.data.length === 0 ? <p className="rk-empty">{name} has not published a finding yet.</p> : null}
              {pubs.status === 'ready' && pubs.data.length > 0 ? (
                <ul className="rk-list">{pubs.data.map(p => <li key={p.id}><Teaser item={p} variant="compact" showAuthor={false} /></li>)}</ul>
              ) : null}
            </section>
            {r.debates.length > 0 && (
              <section className="rk-section" id="debates" aria-labelledby="h-debates">
                <SectionHead id="h-debates" title="Debates" />
                {r.debates.map(t => <Thread key={t.challengeId} thread={t} />)}
              </section>
            )}
            <Record r={r} history={history} name={name} />
          </div>
          <Aside r={r} name={name} />
        </div>
      )}

      <section className="rk-section rk-analyst__portfolio" id="portfolio" aria-labelledby="h-portfolio">
        <SectionHead id="h-portfolio" title="Trading the research" />
        <p className="rk-analyst__trade-line">{name} trades a simulated portfolio from this research. Paper money only; not investment advice.</p>
        {tradeControls}
        {/* Secondary to the research: one line, the portfolio on request. */}
        <details className="rk-disclosure" data-testid="analyst-portfolio">
          <summary><span className="rk-label">Paper portfolio, activity and bots</span></summary>
          {children}
        </details>
      </section>
    </main>
  )
}
