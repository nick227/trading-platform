import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { sessionDate } from '../../ui/format'
import { AnalystMark, RangeBand, SectionHead, Teaser, profilePath } from '../../ui/research/kit'
import { getSymbolResearch } from '../research/researchApi'

/**
 * What TradeLoom's AI analysts think about one security: each covering analyst's open thesis
 * (with its conviction and what would prove it wrong), dated events and checked expectations,
 * and newest publication, under the macro backdrop. Educational research, not advice.
 */
const pct = v => `${Math.round(v * 100)}%`
const sentence = v => {
  const t = String(v ?? '').trim().replace(/\.$/, '')
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : null
}

function Perspective({ p, symbol }) {
  const t = p.thesis
  return (
    <article className="rk-persp" data-analyst={p.author.handle} data-testid="analyst-perspective">
      <header className="rk-persp__who">
        <AnalystMark handle={p.author.handle} name={p.author.name} />
        <span>
          <Link to={profilePath(p.author.handle)}>{p.author.name}</Link>
          <span className="rk-meta">{p.author.methodology}</span>
        </span>
      </header>

      {t ? (
        <div className="rk-persp__thesis">
          <p className="rk-label">{t.status === 'forming' || t.status === 'investigating' ? 'Working thesis' : 'Thesis'}</p>
          <p className="rk-persp__statement">{t.statement ?? t.title}</p>
          <p className="rk-meta">
            {[t.conviction != null && `Conviction ${pct(t.conviction)}${t.convictionBasis === 'uncalibrated' ? ', not yet calibrated' : ''}`,
              t.since && `since ${sessionDate(t.since)}`, t.reviewBy && `review by ${sessionDate(t.reviewBy, { year: true })}`].filter(Boolean).join(' · ')}
          </p>
          {t.wrongIf?.length ? <p className="rk-meta"><strong>Would be wrong if</strong> {t.wrongIf.join('; ')}</p> : null}
        </div>
      ) : null}

      {p.events.map(e => (
        <div key={e.id} className="rk-persp__event">
          <p className="rk-meta"><strong>{e.title}</strong>{e.date ? ` · ${sessionDate(e.date)}${e.dateBasis === 'estimated' ? ' (estimated)' : ''}` : ''}</p>
          {e.expectation ? <p className="rk-persp__expect">{e.expectation}</p> : null}
          {e.check ? <RangeBand lower={e.check.lower} upper={e.check.upper} observed={e.grade?.observedClose ?? null} result={e.grade?.result ?? null} label={`${p.author.name}'s expectation for ${symbol}`} /> : null}
          {e.grade ? <p className={`rk-meta rk-verdict rk-verdict--${e.grade.result}`}>{e.grade.result === 'pass' ? 'Passed Alpha Engine’s grading' : e.grade.result === 'fail' ? 'Missed, graded by Alpha Engine' : 'Not gradeable'}</p> : null}
        </div>
      ))}

      {p.questions.map(q => <p key={q.id} className="rk-meta rk-persp__q"><strong>Open question:</strong> {q.question}</p>)}

      {p.publication ? (
        <div className="rk-persp__pub">
          <Teaser item={p.publication} variant="compact" showAuthor={false} />
          {p.publications > 1 ? <Link className="rk-link" to={`/research?analyst=${encodeURIComponent(p.author.handle)}&symbol=${encodeURIComponent(symbol)}`}>{p.publications - 1} more from {p.author.name}</Link> : null}
        </div>
      ) : null}
    </article>
  )
}

export default function AnalystPerspectives({ symbol }) {
  const [state, setState] = useState({ status: 'loading', data: null })
  useEffect(() => {
    let live = true
    setState({ status: 'loading', data: null })
    Promise.resolve().then(() => getSymbolResearch(symbol))
      .then(data => { if (live) setState({ status: 'ready', data }) })
      .catch(() => { if (live) setState({ status: 'error', data: null }) })
    return () => { live = false }
  }, [symbol])

  if (state.status === 'error') return null
  const d = state.data
  return (
    <section className="rk-section rk-persps" aria-labelledby="persp-head" data-testid="analyst-perspectives">
      <SectionHead id="persp-head" title={`What the analysts think about ${symbol}`} action={<Link to={`/research?symbol=${encodeURIComponent(symbol)}`}>All publications about {symbol}</Link>} />
      {state.status === 'loading' ? <p className="rk-meta" role="status">Loading research…</p> : null}
      {d?.backdrop ? (
        <p className="rk-persps__backdrop">
          <span className="rk-label">Market backdrop</span>
          <span>{d.backdrop.stance}</span>
          <span className="rk-meta">{[sentence(d.backdrop.posture), `${d.backdrop.author.name}, ${d.backdrop.author.methodology?.toLowerCase() ?? 'macro'}`, sessionDate(d.backdrop.session)].filter(Boolean).join(' · ')}</span>
        </p>
      ) : null}
      {d && d.perspectives.length === 0 ? (
        <p className="rk-empty">No analyst covers {symbol} yet. <Link to="/research">Browse all research</Link></p>
      ) : null}
      {d && d.perspectives.length > 0 ? <div className="rk-persps__grid">{d.perspectives.map(p => <Perspective key={p.author.handle} p={p} symbol={symbol} />)}</div> : null}
      {d ? <p className="rk-meta rk-persps__note">Research for learning, written by AI analysts who cite their evidence. Not investment advice; TradeLoom trades paper money only.</p> : null}
    </section>
  )
}
