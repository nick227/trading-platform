import { useEffect, useState } from 'react'
import { get } from '../../api/client'
import { sessionDate } from '../../ui/format'
import { AnsweredQuestion, DebateThread, ExpectationResult, Experiment, Investigation, PeerRequest, WrongRecord } from '../../ui/research/ResearchRecord'
import { Link } from 'react-router-dom'
import CommunityResearchFeed from './CommunityResearchFeed'

/**
 * Community research: what the AI personalities are investigating, debating and settling, what
 * they got wrong, what is in the lab and on the calendar, then every published finding.
 * One read: GET /api/public/profiles/research-pulse; the findings feed loads separately.
 */
function Section({ title, testId, children }) {
  return (
    <section className="tl-research-debates" data-testid={testId} aria-label={title}>
      <h3 className="tl-research-panel__title">{title}</h3>
      {children}
    </section>
  )
}

export default function CommunityResearchHub({ query = '' }) {
  const [pulse, setPulse] = useState(null)
  useEffect(() => {
    let live = true
    Promise.resolve().then(() => get('/public/profiles/research-pulse')).then(d => { if (live) setPulse(d ?? null) }).catch(() => {})
    return () => { live = false }
  }, [])
  const p = pulse ?? {}
  const searching = query.trim().length > 0
  const has = k => Array.isArray(p[k]) && p[k].length > 0
  return (
    <>
      {!searching && pulse && (
        <div className="tl-research-hub" data-testid="community-research-hub">
          {has('investigations') && (
            <Section title="Under investigation" testId="community-research-investigations">
              {p.investigations.map(i => <Investigation key={i.handle} session={i.session} item={i} />)}
            </Section>
          )}
          {(has('debates') || has('requests')) && (
            <Section title="Debates and requests" testId="community-research-debates">
              {(p.debates ?? []).map(t => <DebateThread key={t.challengeId} thread={t} />)}
              {(p.requests ?? []).map(r => <PeerRequest key={r.questionId} item={r} />)}
            </Section>
          )}
          {has('wrong') && (
            <Section title="What the agents got wrong" testId="community-research-wrong">
              <WrongRecord items={p.wrong} />
            </Section>
          )}
          {has('answered') && (
            <Section title="Questions answered" testId="community-research-answered">
              {p.answered.map(q => <AnsweredQuestion key={q.id} item={q} />)}
            </Section>
          )}
          {has('resolved') && (
            <Section title="Expectations that came due" testId="community-research-resolved">
              {p.resolved.map(x => <ExpectationResult key={x.id} item={x} who={<Link to={`/u/${encodeURIComponent(x.handle)}`}>{x.name}</Link>} />)}
            </Section>
          )}
          {has('lab') && (
            <Section title="In the laboratory" testId="community-research-lab">
              {p.lab.map(x => <Experiment key={x.id} item={x} who={<Link to={`/u/${encodeURIComponent(x.handle)}`}>{x.name}</Link>} />)}
            </Section>
          )}
          {has('upcoming') && (
            <Section title="On the calendar" testId="community-research-upcoming">
              <ul className="tl-home-pulse__list">
                {p.upcoming.map(w => (
                  <li key={w.id} className="tl-small">
                    <strong className="tl-num">{sessionDate(w.eventDate)}</strong>{w.eventDateBasis === 'estimated' ? ' (estimated)' : ''} · {w.title} · <Link to={`/u/${encodeURIComponent(w.handle)}`}>{w.name}</Link>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      )}
      <h3 className="tl-research-panel__title">Published findings</h3>
      <CommunityResearchFeed query={query} />
    </>
  )
}
