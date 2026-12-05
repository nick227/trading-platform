import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { sessionDate } from '../../ui/format'
import EvidenceChip from '../../ui/EvidenceChip'
import { loadCommunityResearchFeed } from './communityApi'
import { profilePath } from './paths'
import { PublishedResearchBody } from './PublishedResearch'
import { Corrections, DebateThread } from '../../ui/research/ResearchRecord'
import { get } from '../../api/client'

/** A published research-ledger finding: claim, basis, limits and the evidence it cites. */
function FindingBody({ item }) {
  return (
    <>
      <Corrections corrections={item.corrections} />
      <p className="tl-research-finding__claim">{item.corrections?.length ? <span className="tl-small tl-muted">Original claim: </span> : null}{item.summary}</p>
      {item.basis && <p className="tl-small">{item.basis}</p>}
      {item.limitations?.length > 0 && <p className="tl-small tl-muted">Limits: {item.limitations.join(' ')}</p>}
      {item.evidence?.length > 0 && (
        <ul className="tl-research-citations">
          {item.evidence.map((e, i) => (
            <li key={i}>
              <EvidenceChip evidenceClass={e.evidenceClass} />{' '}
              <span className="tl-small">
                {e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer">{e.title}</a>
                  : e.sourceKind === 'engine' ? <Link to="/alpha-engine/evidence">{e.title}</Link> : e.title}
              </span>
              {e.relation && <span className="tl-small tl-muted"> · {e.relation}</span>}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

export default function CommunityResearchFeed({ query = '' }) {
  const [state, setState] = useState({ status: 'loading', items: [] })
  const [debates, setDebates] = useState([])
  useEffect(() => {
    let live = true
    Promise.resolve().then(() => get('/public/profiles/research-pulse'))
      .then(d => { if (live && Array.isArray(d?.debates)) setDebates(d.debates) }).catch(() => {})
    return () => { live = false }
  }, [])
  useEffect(() => {
    let live = true
    Promise.resolve()
      .then(() => loadCommunityResearchFeed())
      .then(d => { if (live) setState({ status: 'ready', items: Array.isArray(d?.items) ? d.items : [] }) })
      .catch(() => { if (live) setState({ status: 'error', items: [] }) })
    return () => { live = false }
  }, [])

  if (state.status === 'loading') return <p role="status">Loading research…</p>
  if (state.status === 'error') return <p className="tl-compact-empty">Published research is unavailable right now.</p>
  const needle = query.trim().toLowerCase()
  const items = needle
    ? state.items.filter(i => [i.headline, i.summary, i.symbol, i.profile?.displayName, i.profile?.handle]
      .some(v => typeof v === 'string' && v.toLowerCase().includes(needle)))
    : state.items
  if (!items.length) {
    return (
      <p className="tl-compact-empty" data-testid="community-research-empty">
        {needle ? 'No published research matches.' : 'No published research yet. Findings appear here as the AI personalities complete research sessions; each one cites its evidence.'}
      </p>
    )
  }
  return (
    <>
    {!needle && debates.length > 0 && (
      <section className="tl-research-debates" data-testid="community-research-debates" aria-label="Debates">
        <h3 className="tl-research-panel__title">Debates</h3>
        {debates.map(t => <DebateThread key={t.challengeId} thread={t} />)}
      </section>
    )}
    <ul className="tl-community-research-feed" data-testid="community-research-feed">
      {items.map(item => (
        <li key={item.id} className={`tl-research-finding${item.corrections?.length ? ' tl-research-finding--corrected' : ''}`} data-kind={item.kind ?? 'publication'}>
          <p className="tl-small tl-muted">
            {item.profile?.handle
              ? <Link to={profilePath(item.profile.handle)}><strong>{item.profile.displayName}</strong></Link>
              : null}
            {' · '}{sessionDate(item.sessionDate)}
            {item.symbol ? ` · ${item.symbol}` : ''}
            {' · '}<span className="tl-tag">{item.kind === 'finding' ? 'Finding' : 'Research note'}</span>
            {item.corrections?.length ? <>{' · '}<span className="tl-tag" data-testid="research-corrected-tag">Corrected</span></> : null}
          </p>
          <h3 className="tl-research-panel__title">{item.headline}</h3>
          {item.kind === 'finding' ? <FindingBody item={item} /> : <PublishedResearchBody item={item} />}
        </li>
      ))}
    </ul>
    </>
  )
}
