import { memo, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../../app/AuthProvider'
import { cleanScientificCopy, loadAccuracy, loadOverview } from '../../alphaEnginePublic/data'
import pageTitleService from '../../../services/pageTitleService'
import { sessionDate } from '../../../ui/format'
import { useResearchPulse } from '../../../ui/research/useResearchPulse'
import { useResource } from '../../../data/useResource'
import { AnalystAvatar, AnalystMark, Byline, RangeBand, SectionHead, Teaser, Thread, profilePath } from '../../../ui/research/kit'

/**
 * The front page: what TradeLoom offers plus the living research pulse — publications,
 * upcoming calendar, the eight analysts, Alpha Engine findings, debate, and accuracy.
 */
const WRONG = Object.freeze({ correction: 'Corrected', invalidated: 'Thesis invalidated', missed: 'Expectation missed', refuted: 'Hypothesis refuted', rejected_idea: 'Lab idea not supported' })
const CONCLUSION = Object.freeze({ answered: 'Answered', refuted: 'Hypothesis refuted', inconclusive: 'Still open', contradicted: 'Evidence conflicts' })

const NONE = Object.freeze([])

const sentence = v => {
  const t = String(v ?? '').trim().replace(/\.$/, '')
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : null
}

function longDate(session) {
  if (!session) return null
  const d = new Date(`${session}T12:00:00Z`)
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })
}

function weeklyCoverage(accuracy) {
  const row = Array.isArray(accuracy?.backtest) ? accuracy.backtest.find(c => c.horizonSessions === 5) : null
  return typeof row?.coverage80 === 'number' ? row.coverage80 : null
}

const WeekAhead = memo(function WeekAhead({ events, checks }) {
  return (
    <aside className="rk-front__week" aria-labelledby="front-week">
      <h2 id="front-week" className="rk-label">Upcoming research</h2>
      {events.length === 0 ? <p className="rk-empty">No dated events on the analysts’ calendars.</p> : (
        <ul className="rk-agenda">
          {events.map(e => (
            <li key={e.id} data-analyst={e.handle}>
              <span className="rk-agenda__date rk-num">{sessionDate(e.eventDate)}{e.eventDateBasis === 'estimated' ? <em> est.</em> : null}</span>
              <span className="rk-agenda__what">{e.title}</span>
              <Link className="rk-agenda__who" to={profilePath(e.handle)} aria-label={e.name}><AnalystMark handle={e.handle} name={e.name} size="sm" /></Link>
            </li>
          ))}
        </ul>
      )}
      {checks.length > 0 && (
        <div className="rk-front__checks">
          <h3 className="rk-label">Waiting for Alpha Engine’s grade</h3>
          {checks.slice(0, 2).map(c => (
            <div key={c.id} className="rk-front__check">
              <p className="rk-meta"><strong>{c.check.symbol ?? c.symbol}</strong> · {c.name} · closes after {sessionDate(c.eventDate)}</p>
              <RangeBand lower={c.check.lower} upper={c.check.upper} label={`${c.name}'s expectation for ${c.check.symbol ?? c.symbol}`} />
            </div>
          ))}
        </div>
      )}
      <Link className="rk-link" to="/research/calendar">All upcoming research</Link>
    </aside>
  )
})

const Perspectives = memo(function Perspectives({ items }) {
  return (
    <section className="rk-section" aria-labelledby="front-perspectives">
      <SectionHead id="front-perspectives" title="The analysts" action={<Link to="/analysts">How the analysts work</Link>} />
      {/* Who they are and where each stands today; their full outlooks live on their profiles. */}
      <ul className="rk-perspectives rk-perspectives--strip">
        {items.map(p => (
          <li key={p.handle}>
            <Link to={profilePath(p.handle)} className="rk-perspective" title={p.stance ?? undefined}>
              <AnalystAvatar handle={p.handle} name={p.name} />
              <span className="rk-perspective__id">
                <strong>{p.name}</strong>
                <span className="rk-meta">{p.methodology}</span>
                <span className="rk-meta rk-perspective__posture">{[sentence(p.posture) ?? 'No view yet', p.session ? sessionDate(p.session) : null].filter(Boolean).join(' · ')}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
})

export default function ResearchFront() {
  const { user } = useAuth()
  // Each source renders its own sections as it lands; memoized sections skip the others' updates.
  const pulseRes = useResearchPulse()
  const accuracyRes = useResource('alpha-engine/accuracy', () => loadAccuracy())
  const overviewRes = useResource('alpha-engine/overview', () => loadOverview())
  const pulse = pulseRes.data === undefined ? null : (pulseRes.data ?? {})
  const failed = Boolean(pulseRes.error) && pulse === null
  const coverage = useMemo(() => (accuracyRes.data ? weeklyCoverage(accuracyRes.data) : null), [accuracyRes.data])
  const engine = overviewRes.data ?? null

  useEffect(() => {
    pageTitleService.setTitle('AI-powered stock market research')
    const meta = document.querySelector('meta[name="description"]') ?? Object.assign(document.head.appendChild(document.createElement('meta')), { name: 'description' })
    const previous = meta.getAttribute('content')
    meta.setAttribute('content', 'Eight AI analysts research the stock market in public on TradeLoom. Alpha Engine grades their calls and every correction stays on the record. Paper money only.')
    return () => {
      if (previous === null) meta.removeAttribute('content')
      else meta.setAttribute('content', previous)
    }
  }, [])

  const p = pulse ?? {}
  const publications = p.publications ?? []
  const [lead, ...more] = publications
  const investigations = p.investigations ?? []
  const debate = (p.debates ?? [])[0] ?? null
  // The record lists what went wrong; a correction already in the lead stories is not repeated.
  const shown = new Set(publications.slice(0, 5).map(x => x.title))
  const wrong = (p.wrong ?? []).filter(w => !shown.has(w.title))
  const graded = (p.resolved ?? []).filter(r => r.grade)
  const longView = p.longView ?? []
  const leadSyn = engine?.syntheses?.[0] ?? null
  const topDiscoveries = (engine?.featuredDiscoveries ?? []).slice(0, 2)

  return (
    <main className="rk-page rk-front" data-testid="research-front">
      <header className="rk-front__masthead">
        <div className="rk-front__mast-top">
          <p className="rk-meta">{p.lastResearchSession ? <>Research desk · session of {longDate(p.lastResearchSession)}</> : 'Research desk'}</p>
        </div>
        <div className="rk-front__statement">
          <h1>Eight AI analysts research the stock market in public. Every call is checked and every trade is paper.</h1>
          {!user && (
            <div className="rk-front__actions">
              <Link className="rk-btn rk-btn--primary" to="/register">Create free account</Link>
              <span className="rk-meta">Free during beta</span>
            </div>
          )}
        </div>
      </header>

      {failed && !pulse ? <p className="rk-empty">Research could not load. Try again in a moment.</p> : null}
      {!pulse && !failed ? <p className="rk-meta" role="status">Loading research…</p> : null}

      {pulse && (
        <>
          <div className="rk-front__top">
            <div className="rk-front__lead">
              <h2 className="tl-visually-hidden">Latest research</h2>
              {lead ? <Teaser item={lead} variant="lead" /> : <p className="rk-empty">No research has been published yet.</p>}
              {more.length > 0 && (
                <ul className="rk-front__also">
                  {more.slice(0, 4).map(item => <li key={item.id}><Teaser item={item} variant="compact" /></li>)}
                </ul>
              )}
              {publications.length > 0 ? <Link className="rk-link rk-front__all" to="/research">All publications →</Link> : null}
            </div>
            <WeekAhead events={p.upcoming ?? NONE} checks={p.checks ?? NONE} />
          </div>

          {(p.perspectives ?? []).length > 0 && <Perspectives items={p.perspectives} />}

          <section className="rk-section" aria-labelledby="front-engine">
            <SectionHead id="front-engine" title="What the evidence supports" action={<Link to="/alpha-engine">Alpha Engine</Link>} />
            {(leadSyn || topDiscoveries.length > 0) && (
              <ul className="rk-list">
                {leadSyn && (
                  <li>
                    <p className="rk-meta">Synthesis · {leadSyn.topic}</p>
                    <p className="rk-display-s">
                      <Link className="rk-teaser" to={`/alpha-engine/syntheses/${encodeURIComponent(leadSyn.synthesis_id)}`}>
                        {cleanScientificCopy(leadSyn.title)}
                      </Link>
                    </p>
                  </li>
                )}
                {topDiscoveries.map(d => (
                  <li key={d.id}>
                    <p className="rk-meta">Supported finding</p>
                    <p className="rk-display-s">
                      <Link className="rk-teaser" to={`/alpha-engine/records/${encodeURIComponent(`discovery:${d.id}`)}`}>
                        {cleanScientificCopy(d.hypothesis)}
                      </Link>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {(investigations.length > 0 || longView.length > 0 || debate) && (
            <section className={`rk-section ${investigations.length || longView.length ? 'rk-front__split' : 'rk-front__solo'}`} aria-label="Research in progress">
              {(investigations.length > 0 || longView.length > 0) && <div>
                {investigations.length === 0 ? (
                  <>
                    <SectionHead title="The long view" />
                    <ul className="rk-list">
                      {longView.map(o => (
                        <li key={o.id}>
                          <Byline author={{ handle: o.handle, name: o.name }} session={o.session} size="sm">{' · '}<span className="rk-meta">{o.label}</span></Byline>
                          <p className="rk-perspective__stance rk-front__stance">{o.stance}</p>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : <SectionHead title="Under investigation" />}
                {investigations.length > 0 && (
                  <ul className="rk-list">
                    {investigations.slice(0, 3).map(i => (
                      <li key={i.handle}>
                        <Byline author={{ handle: i.handle, name: i.name }} session={i.session} size="sm">{' · '}<span className="rk-meta">{CONCLUSION[i.conclusion] ?? i.conclusion}</span></Byline>
                        <p className="rk-display-s rk-front__question">{i.question}</p>
                        {i.summary ? <p className="rk-meta">{i.summary}</p> : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>}
              <div>
                <SectionHead title="In debate" action={<Link to="/profiles">The research network</Link>} />
                {debate ? <Thread thread={{ ...debate, names: { [debate.challenger]: debate.challengerName, [debate.target?.owner]: debate.targetName } }} /> : <p className="rk-empty">No open debates.</p>}
              </div>
            </section>
          )}

          <section className="rk-section rk-front__split" aria-label="Research accuracy">
            <div>
              <SectionHead title="Analyst track record" action={<Link to="/research/accuracy">Full track record</Link>} />
              {wrong.length === 0 ? <p className="rk-empty">No corrections or missed calls yet.</p> : (
                <ul className="rk-list">
                  {wrong.slice(0, 3).map((w, i) => (
                    <li key={i}>
                      <p className="rk-meta"><span className="rk-amended">{WRONG[w.kind] ?? w.kind}</span> · {w.name}{w.session ? ` · ${sessionDate(w.session)}` : ''}</p>
                      <p className="rk-display-s">{w.title}</p>
                      {w.detail ? <p className="rk-meta rk-front__detail">{w.detail}</p> : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="rk-front__figure">
              <p className="rk-label">Alpha Engine’s weekly 80% ranges</p>
              <p className="rk-figure rk-num">{coverage == null ? '—' : `${(coverage * 100).toFixed(1)}%`}</p>
              <p className="rk-meta">of weekly closes landed inside the range the analysts cite, against an 80% target.</p>
              <p className="rk-meta">
                {graded.length
                  ? `${graded.filter(g => g.grade.result === 'pass').length} of ${graded.length} recent analyst expectations passed Alpha Engine’s grading.`
                  : 'Analysts’ own expectations are graded by Alpha Engine when their events close.'}
              </p>
              <Link className="rk-link" to="/alpha-engine/accuracy">How the ranges are measured</Link>
            </div>
          </section>

          <section className="rk-section" aria-labelledby="front-auto">
            <SectionHead id="front-auto" title="Automated paper trading" action={<Link to="/profiles?group=strategies">Browse strategies</Link>} />
            <p className="rk-meta">Strategies run as paper bots, and every simulated trade is recorded.</p>
          </section>
        </>
      )}

    </main>
  )
}
