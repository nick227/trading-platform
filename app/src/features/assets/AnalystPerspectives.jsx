import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { sessionDate, ratioPct } from '../../ui/format'
import { AnalystMark, RangeBand, SectionHead, Teaser, profilePath } from '../../ui/research/kit'
import { CorporateDevelopmentsList, DisclosedRisksList, ManagementStatementsList, ReportedMetricsList, VerifiedFactsList } from '../research/CompanyResearchPanels'
import { getSymbolResearch } from '../research/researchApi'

/**
 * Company-centered research on one security: unified factual company dossier (verified facts,
 * reported metrics, disclosed risks, management statements), analyst theses/expectations, and
 * all published research for the symbol, under the macro backdrop.
 */
const pct = v => ratioPct(v, 0)
const sentence = v => {
  const t = String(v ?? '').trim().replace(/\.$/, '')
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : null
}
const cleanBackdropStance = v => String(v ?? '').replace(/\brisk_off\b/gi, 'risk-off').replace(/\brisk_on\b/gi, 'risk-on')

function Perspective({ p, symbol, showPublications = true }) {
  const t = p.thesis
  const dossier = t?.dossier ?? null
  const hasThesisBlock = Boolean(t && !dossier)
  if (!hasThesisBlock && !p.events?.length && !p.questions?.length && !(showPublications && p.publication)) return null
  return (
    <article className="rk-persp" data-analyst={p.author.handle} data-testid="analyst-perspective">
      <header className="rk-persp__who">
        <AnalystMark handle={p.author.handle} name={p.author.name} />
        <span>
          <Link to={profilePath(p.author.handle)}>{p.author.name}</Link>
          <span className="rk-meta">{p.author.methodology}</span>
        </span>
      </header>

      {hasThesisBlock ? (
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

      {showPublications && p.publication ? (
        <div className="rk-persp__pub">
          <Teaser item={p.publication} variant="compact" showAuthor={false} />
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

  const d = state.data
  const perspectives = d?.perspectives ?? []
  const publications = d?.publications ?? []
  const dossiers = perspectives.map(p => p.thesis?.dossier).filter(Boolean)
  const allMetrics = dossiers.flatMap(dos => dos.reportedMetrics ?? [])
  const allFacts = dossiers.flatMap(dos => dos.verifiedFacts ?? [])
  const allRisks = dossiers.flatMap(dos => dos.disclosedRisks ?? [])
  const allStatements = dossiers.flatMap(dos => dos.managementStatements ?? [])
  const hasCompanyDossier = allMetrics.length > 0 || allFacts.length > 0 || allRisks.length > 0 || allStatements.length > 0
  const showPublicationsInCards = publications.length === 0
  const activePerspectiveCards = perspectives.filter(p => {
    const t = p.thesis
    const hasThesisBlock = Boolean(t && !t.dossier)
    return hasThesisBlock || p.events?.length > 0 || p.questions?.length > 0 || (showPublicationsInCards && p.publication)
  })

  return (
    <section className="rk-section rk-persps" aria-labelledby="persp-head" data-testid="analyst-perspectives">
      <SectionHead id="persp-head" title={`Research on ${symbol}`} />
      {state.status === 'loading' ? <p className="rk-meta" role="status">Loading…</p> : null}
      {state.status === 'error' ? <p className="rk-meta" role="status">Research for {symbol} could not be loaded.</p> : null}
      {d?.backdrop ? (
        <p className="rk-persps__backdrop">
          <span className="rk-label">Market backdrop</span>
          <span>{cleanBackdropStance(d.backdrop.stance)}</span>
          <span className="rk-meta">{[sentence(d.backdrop.posture), `${d.backdrop.author.name}, ${d.backdrop.author.methodology?.toLowerCase() ?? 'macro'}`, sessionDate(d.backdrop.session)].filter(Boolean).join(' · ')}</span>
        </p>
      ) : null}
      {d && !hasCompanyDossier && activePerspectiveCards.length === 0 && publications.length === 0 ? (
        <p className="rk-empty">No analyst observations recorded for {symbol} yet.</p>
      ) : null}
      {hasCompanyDossier ? (
        <div className="rk-company-dossier" data-testid="company-research-dossier">
          <ReportedMetricsList metrics={allMetrics} />
          <VerifiedFactsList facts={allFacts} />
          <DisclosedRisksList risks={allRisks} />
          <ManagementStatementsList statements={allStatements} />
        </div>
      ) : null}
      {activePerspectiveCards.length > 0 ? (
        <div className="rk-persps__grid">
          {activePerspectiveCards.map(p => <Perspective key={p.author.handle} p={p} symbol={symbol} showPublications={showPublicationsInCards} />)}
        </div>
      ) : null}
      {publications.length > 0 ? <CorporateDevelopmentsList publications={publications} /> : null}
      {d && (hasCompanyDossier || activePerspectiveCards.length > 0 || publications.length > 0) ? (
        <p className="rk-meta rk-persps__note">Simulated AI observations. Not investment advice.</p>
      ) : null}
    </section>
  )
}
