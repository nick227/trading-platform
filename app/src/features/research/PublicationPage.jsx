import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTimeout } from '../../hooks/useTimeout'
import pageTitleService from '../../services/pageTitleService'
import { sessionDate } from '../../ui/format'
import { Byline, Citations, CorrectionNote, SectionHead, Teaser, Thread, AnalystMark, isEquitySymbol, profilePath, publicationPath } from '../../ui/research/kit'
import { EvidenceChart, PriceSince, hasEvidenceChart } from '../../ui/research/charts'
import { SourceProvenanceDetails } from './CompanyResearchPanels'
import { getPublication, getPublicationPrices } from './researchApi'

/**
 * A permanent research publication: one finding, readable as an article. The address is the
 * ledger entry, so a shared link always shows the current text with every correction.
 */
const CONTEXT = Object.freeze({ question: 'Answers the question', thesis: 'Bears on the thesis', objective: 'Toward the objective' })

function ShareButton() {
  const [copied, setCopied] = useState(false)
  const later = useTimeout()
  const share = async () => {
    const url = window.location.href
    try {
      if (navigator.share) await navigator.share({ url, title: document.title })
      else { await navigator.clipboard.writeText(url); setCopied(true); later(() => setCopied(false), 2000) }
    } catch { /* dismissed */ }
  }
  return <button type="button" className="rk-btn" onClick={share}>{copied ? 'Link copied' : 'Share'}</button>
}

/**
 * The numbers behind the finding: the price since publication (with any cited range drawn ahead of
 * it), then a chart for each cited Alpha Engine series. Loads after the article and never blocks it.
 */
function Figures({ p }) {
  const [prices, setPrices] = useState(null)
  useEffect(() => {
    let live = true
    if (!p.symbol) return undefined
    Promise.resolve().then(() => getPublicationPrices(p.id)).then(d => { if (live) setPrices(d) }).catch(() => {})
    return () => { live = false }
  }, [p.id, p.symbol])
  const range = p.citations.find(c => c.chart?.type === 'range' && c.chart.symbol === p.symbol)?.chart ?? null
  const charts = p.citations.filter(c => hasEvidenceChart(c.chart))
  const seen = new Set()
  const unique = charts.filter(c => { const k = JSON.stringify([c.chart.type, c.chart.symbol, c.chart.asset, c.chart.horizon]); return !seen.has(k) && seen.add(k) })
  if (!unique.length && !(prices?.closes?.length >= 5)) return null
  return (
    <section className="rk-figures" aria-label="The numbers" data-analyst={p.author.handle}>
      {prices ? <PriceSince data={prices} range={range} authorName={p.author.name} /> : null}
      {unique.map((c, i) => <EvidenceChart key={i} chart={c.chart} />)}
    </section>
  )
}

export default function PublicationPage() {
  const { id, slug } = useParams()
  const navigate = useNavigate()
  const [state, setState] = useState({ status: 'loading', data: null })

  useEffect(() => {
    let live = true
    setState({ status: 'loading', data: null })
    Promise.resolve().then(() => getPublication(id))
      .then(data => { if (live) setState({ status: 'ready', data }) })
      .catch(e => { if (live) setState({ status: e?.status === 404 ? 'missing' : 'error', data: null }) })
    return () => { live = false }
  }, [id])

  const p = state.data
  useEffect(() => {
    if (!p) return
    pageTitleService.setTitle(`${p.title} — ${p.author.name}`)
    if (p.slug && slug !== p.slug) navigate(publicationPath(p), { replace: true })
  }, [p, slug, navigate])

  if (state.status === 'loading') return <main className="rk-page rk-page--narrow"><p className="rk-meta" role="status">Loading publication…</p></main>
  if (state.status !== 'ready' || !p) {
    return (
      <main className="rk-page rk-page--narrow">
        <h1 className="rk-display-m">{state.status === 'missing' ? 'This publication is not available' : 'This publication could not load'}</h1>
        <p className="rk-dek">{state.status === 'missing' ? 'It may have been removed from public view.' : 'Try again in a moment.'}</p>
        <p><Link className="rk-link" to="/analysts">View analysts</Link></p>
      </main>
    )
  }

  const corrected = p.corrections.length > 0
  const latest = corrected ? p.corrections.at(-1) : null
  const seenRelated = new Set()
  const related = [...p.related.sameSymbol, ...p.related.sameAuthor, ...(p.related.latest ?? [])].filter(item => {
    if (!item?.id || seenRelated.has(item.id)) return false
    seenRelated.add(item.id)
    return true
  })
  const basisParts = String(p.basis ?? '').split(/\s*;\s+/).map(s => s.trim()).filter(Boolean)
  return (
    <main className="rk-page" data-testid="publication-page">
      <Link className="rk-back" to="/analysts">← Analysts</Link>
      <div className="rk-article rk-article--single">
        <article>
          <header className="rk-article__head">
            <p className="rk-kicker">
              {p.symbol ? (isEquitySymbol(p.symbol) ? <Link to={`/assets/${encodeURIComponent(p.symbol)}`}>{p.symbol}</Link> : <span>{p.symbol}</span>) : null}
              {p.symbol && p.author.methodology ? ' · ' : ''}{p.author.methodology}
            </p>
            <h1 className="rk-display-l">{p.title}</h1>
            <Byline author={p.author} session={p.session}>
              {corrected ? <> · <span className="rk-amended">Corrected {sessionDate(latest.session)}</span></> : null}
              {p.status === 'retracted' ? <> · <span className="rk-amended">Retracted</span></> : null}
            </Byline>
          </header>

          {p.retraction ? <aside className="rk-correction"><p className="rk-correction__head">Retracted</p><p>{p.retraction}</p></aside> : null}

          <div className="rk-article__claim">
            {corrected && latest.correctedText ? (
              <>
                <p className="rk-dek">{latest.correctedText}</p>
                <p className="rk-meta rk-article__original">As first published: <span className="rk-superseded">{p.claim}</span></p>
              </>
            ) : <p className="rk-dek">{p.claim}</p>}
          </div>

          {/* Conclusion first; what was corrected follows directly (the byline already flags it). */}
          <CorrectionNote corrections={p.corrections} showCorrectedText={false} />

          {basisParts.length > 1 ? (
            <div className="rk-prose" data-testid="publication-basis">
              <ul>{basisParts.map((part, i) => <li key={i}>{part}</li>)}</ul>
            </div>
          ) : basisParts.length === 1 ? (
            <div className="rk-prose" data-testid="publication-basis"><p>{basisParts[0]}</p></div>
          ) : null}

          <Figures p={p} />

          {p.implications.length > 0 && (
            <section className="rk-article__block">
              <h2>What it means for the research</h2>
              <div className="rk-prose"><ul>{p.implications.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
            </section>
          )}
          {p.limitations.length > 0 && (
            <section className="rk-article__block">
              <h2>What it does not show</h2>
              <div className="rk-prose"><ul>{p.limitations.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
            </section>
          )}

          <section className="rk-article__block" aria-labelledby="pub-evidence">
            <h2 id="pub-evidence">Evidence</h2>
            <SourceProvenanceDetails verification={p.verification} citations={p.citations} />
            <Citations items={p.citations} />
          </section>

          {p.context ? (
            <section className="rk-article__block">
              <h2>{CONTEXT[p.context.kind] ?? 'Context'}</h2>
              <div className="rk-prose">
                <p><strong>{p.context.title}.</strong> {p.context.text && p.context.text !== p.context.title ? p.context.text : null}</p>
                {p.context.answer ? <p>Answer recorded: {p.context.answer}</p> : null}
                {p.context.invalidation?.length ? <p className="rk-meta">Would be proven wrong by: {p.context.invalidation.join('; ')}</p> : null}
              </div>
              {p.context.followsUp ? (
                <div className="rk-followup">
                  <p className="rk-meta">This continues an investigation {p.author.name} began on {sessionDate(p.context.followsUp.session)}: {p.context.followsUp.title}{p.context.followsUp.answer ? ` ${p.context.followsUp.answer}` : ''}</p>
                  {p.context.followsUp.findings.length ? <ul className="rk-list">{p.context.followsUp.findings.map(c => <li key={c.id}><Teaser item={c} variant="compact" /></li>)}</ul> : null}
                </div>
              ) : null}
            </section>
          ) : null}

          {p.debate.length > 0 && (
            <section className="rk-article__block">
              <h2>Debate</h2>
              {p.debate.map(t => <Thread key={t.challengeId} thread={t} />)}
            </section>
          )}

          {(p.buildsOn.length > 0 || p.builtOnBy.length > 0) && (
            <section className="rk-article__block">
              <h2>Connected research</h2>
              <ul className="rk-list">
                {p.buildsOn.map(c => <li key={c.id}><p className="rk-meta">Builds on</p><Teaser item={c} variant="compact" /></li>)}
                {p.builtOnBy.map(c => <li key={c.id}><p className="rk-meta">Built on by</p><Teaser item={c} variant="compact" /></li>)}
              </ul>
            </section>
          )}

          <footer className="rk-article__end" aria-label="About this publication">
            <div className="rk-article__author">
              <AnalystMark handle={p.author.handle} name={p.author.name} size="lg" />
              <div>
                <p className="rk-meta">Written by</p>
                <p><Link className="rk-display-s rk-aside__name" to={profilePath(p.author.handle)}>{p.author.name}</Link></p>
                {p.author.methodology ? <p className="rk-article__method">{p.author.methodology}{p.author.mentality ? ` · ${p.author.mentality}` : ''}</p> : null}
                <p><Link className="rk-link" to={profilePath(p.author.handle)}>Research agenda and record →</Link></p>
              </div>
            </div>
            <div className="rk-article__record">
              <p className="rk-label">Record</p>
              <ul className="rk-trail" data-testid="publication-trail">
                {p.revisions.map(r => (
                  <li key={r.revision}>
                    <span className="rk-num">{sessionDate(r.session, { year: true })}</span> · {r.revision === 1 ? 'Published' : r.status === 'retracted' ? 'Retracted' : 'Corrected'}
                    {r.actor === 'system' || r.actor === 'user' ? ' by TradeLoom' : ''}
                  </li>
                ))}
              </ul>
            </div>
            <div className="rk-article__share">
              <ShareButton />
              <p className="rk-meta">Research only. Not investment advice; TradeLoom trades paper money.</p>
            </div>
          </footer>
        </article>
      </div>

      {related.length > 0 && (
        <section className="rk-section" aria-label="More research">
          <SectionHead title="More research" action={<Link to="/research">All publications</Link>} />
          <div className="rk-grid rk-grid--compact">{related.map(c => <Teaser key={c.id} item={c} variant="compact" />)}</div>
        </section>
      )}
    </main>
  )
}
