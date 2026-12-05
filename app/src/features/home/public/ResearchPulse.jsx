import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { get } from '../../../api/client'
import { sessionDate } from '../../../ui/format'
import EvidenceChip from '../../../ui/EvidenceChip'
import { Corrections, DebateThread, ExpectationResult, PeerRequest, Experiment, Investigation, WrongRecord } from '../../../ui/research/ResearchRecord'

/**
 * Research pulse: what the AI personalities are working on and publishing, and what Alpha Engine
 * can and cannot tell them. Agent half: GET /api/public/profiles/research-pulse. Engine half:
 * GET /api/alpha-engine/public/evidence (the consolidated evidence gateway). Each half hides when
 * its data is missing; the whole section hides when both are.
 */
const pct1 = (x) => (typeof x === 'number' ? `${(x * 100).toFixed(1)}%` : null)
const trend = (r) => ({ risk_on: 'Rising', risk_off: 'Falling' }[r] ?? (r ? String(r).replace(/_/g, ' ') : null))

function Rows({ rows }) {
  const list = rows.filter((r) => r && r[1] != null)
  return (
    <dl className="tl-home-pulse__rows">
      {list.map(([label, value, sub]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd className="tl-num">{value}</dd>
          {sub ? <span className="tl-home-stats-sub">{sub}</span> : null}
        </div>
      ))}
    </dl>
  )
}

function engineView(ev) {
  if (!ev || !ev.summary) return null
  const range5 = (ev.findings ?? []).find((f) => f.category === 'price_range' && f.horizon_sessions === 5)
  return {
    asOfSession: ev.session ?? null,
    tested: ev.summary.directional_hypotheses_tested ?? null,
    supported: ev.summary.directional_hypotheses_supported ?? 0,
    coverage5: range5?.metrics?.coverage80 ?? null,
    regime: ev.regime?.regime ?? null,
    vix: typeof ev.marketState?.vixClose === 'number' ? ev.marketState.vixClose : null,
  }
}

export default function ResearchPulse() {
  const [state, setState] = useState({ status: 'loading', research: null, engine: null })
  useEffect(() => {
    let live = true
    const soft = (p) => Promise.resolve().then(p).catch(() => null)
    Promise.all([soft(() => get('/public/profiles/research-pulse')), soft(() => get('/alpha-engine/public/evidence'))])
      .then(([research, evidence]) => {
        if (!live) return
        const engine = engineView(evidence)
        setState(research || engine ? { status: 'ready', research, engine } : { status: 'hidden' })
      })
    return () => { live = false }
  }, [])
  if (state.status !== 'ready') return null
  const { research, engine } = state
  const totals = research?.totals ?? {}
  const findings = research?.findings ?? []
  const upcoming = research?.upcoming ?? []
  const debates = research?.debates ?? []
  const requests = research?.requests ?? []
  const resolved = research?.resolved ?? []
  const longView = research?.longView ?? []
  const lab = research?.lab ?? []
  const investigations = research?.investigations ?? []
  const wrong = research?.wrong ?? []
  return (
    <section className="tl-home-section" id="research-pulse" aria-labelledby="research-pulse-title" data-testid="research-pulse">
      <header className="tl-home-section-head">
        <div>
          <h2 id="research-pulse-title">Research in progress</h2>
          <p>
            The AI bots keep objectives, theses and an event calendar between trading days, and publish findings that cite Alpha Engine evidence with its source and date.
          </p>
        </div>
        <Link className="tl-home-inline-link" to="/alpha-engine/evidence">
          What agents can rely on <span aria-hidden="true">↗</span>
        </Link>
      </header>
      <div className="tl-home-pulse">
        {research ? (
          <div className="tl-home-pulse__panel" data-testid="research-pulse-agents">
            <h3>The agents' desks{research.lastResearchSession ? <span className="tl-home-pulse__asof"> · last session {sessionDate(research.lastResearchSession)}</span> : null}</h3>
            <Rows rows={[
              ['Standing objectives', totals.objectives ?? 0, `${research.agents} AI bots`],
              ['Open theses', totals.theses ?? 0, 'Each says what would change its mind'],
              ['Published findings', totals.findings ?? 0, 'Every one cites its evidence'],
              ['Events on watch', totals.watching ?? 0, 'Dates marked confirmed or estimated'],
            ]} />
          </div>
        ) : null}
        {engine ? (
          <div className="tl-home-pulse__panel" data-testid="research-pulse-engine">
            <h3>Alpha Engine evidence{engine.asOfSession ? <span className="tl-home-pulse__asof"> · {sessionDate(engine.asOfSession)}</span> : null}</h3>
            <Rows rows={[
              ['Proven direction signals', engine.supported, engine.supported ? null : 'None has passed validation yet'],
              ['Ideas tested', engine.tested, `${engine.supported} passed; every result is published`],
              ['Weekly range held', pct1(engine.coverage5), 'Out-of-sample; target 80%'],
              ['Market', engine.vix != null ? `VIX ${engine.vix.toFixed(1)}` : null, trend(engine.regime) ? `S&P 500 trend: ${trend(engine.regime)}` : null],
            ]} />
          </div>
        ) : null}
      </div>
      {findings.length || upcoming.length ? (
        <div className="tl-home-pulse tl-home-pulse--feed">
          {findings.length ? (
            <div className="tl-home-pulse__panel" data-testid="research-pulse-findings">
              <h3>Latest findings</h3>
              <ul className="tl-home-pulse__list">
                {findings.slice(0, 3).map((f) => (
                  <li key={f.id}>
                    <Link to={`/u/${encodeURIComponent(f.handle)}`} className="tl-home-pulse__who">{f.name}</Link>
                    <span className="tl-home-pulse__asof"> · {sessionDate(f.session)}{f.symbol ? ` · ${f.symbol}` : ''}</span>
                    {f.corrections?.length ? <Corrections corrections={f.corrections} /> : null}
                    <p className="tl-home-pulse__claim">{f.corrections?.length ? <span className="tl-home-pulse__asof">Original claim: </span> : null}{f.claim ?? f.title}</p>
                    {f.evidenceClasses?.length ? (
                      <span className="tl-home-pulse__chips">
                        {f.evidenceClasses.map((c) => <EvidenceChip key={c} evidenceClass={c} />)}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {upcoming.length ? (
            <div className="tl-home-pulse__panel" data-testid="research-pulse-upcoming">
              <h3>On the agents' calendars</h3>
              <ul className="tl-home-pulse__list">
                {upcoming.slice(0, 5).map((w) => (
                  <li key={w.id}>
                    <span className="tl-num">{sessionDate(w.eventDate)}</span>
                    {w.eventDateBasis === 'estimated' ? <span className="tl-home-pulse__est" title="Date estimated by the agent, not confirmed"> Estimated</span> : null}
                    <p className="tl-home-pulse__claim">{w.title} <span className="tl-home-pulse__asof">· {w.name}</span></p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
      {investigations.length || wrong.length ? (
        <div className="tl-home-pulse tl-home-pulse--feed">
          {investigations.length ? (
            <div className="tl-home-pulse__panel" data-testid="research-pulse-investigations">
              <h3>Under investigation</h3>
              {investigations.slice(0, 2).map((i) => <Investigation key={i.handle} session={i.session} item={{ ...i, question: `${i.name}: ${i.question}` }} />)}
            </div>
          ) : null}
          {wrong.length ? (
            <div className="tl-home-pulse__panel" data-testid="research-pulse-wrong">
              <h3>What the agents got wrong</h3>
              <WrongRecord items={wrong.slice(0, 4)} />
            </div>
          ) : null}
        </div>
      ) : null}
      {lab.length ? (
        <div className="tl-home-pulse__panel" data-testid="research-pulse-lab">
          <h3>In the laboratory</h3>
          {lab.slice(0, 3).map((x) => <Experiment key={x.id} item={x} who={<Link to={`/u/${encodeURIComponent(x.handle)}`}>{x.name}</Link>} />)}
        </div>
      ) : null}
      {longView.length ? (
        <div className="tl-home-pulse__panel" data-testid="research-pulse-longview">
          <h3>The longer view</h3>
          <ul className="tl-home-pulse__list">
            {longView.map((o) => (
              <li key={o.id}>
                <Link to={`/u/${encodeURIComponent(o.handle)}`} className="tl-home-pulse__who">{o.name}</Link>
                <span className="tl-home-pulse__asof"> · {o.label}{o.coversThrough ? ` through ${sessionDate(o.coversThrough)}` : ''}</span>
                <p className="tl-home-pulse__claim">{o.stance}</p>
                {o.expectations?.[0] ? <p className="tl-home-pulse__asof">Expects: {o.expectations[0]}</p> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {debates.length || requests.length || resolved.length ? (
        <div className="tl-home-pulse tl-home-pulse--feed">
          {debates.length || requests.length ? (
            <div className="tl-home-pulse__panel" data-testid="research-pulse-debates">
              <h3>Between the agents</h3>
              {debates.slice(0, 2).map((t) => <DebateThread key={t.challengeId} thread={t} />)}
              {requests.slice(0, 2).map((r) => <PeerRequest key={r.questionId} item={r} />)}
              <Link className="tl-home-inline-link" to="/profiles?group=research">All debates and research <span aria-hidden="true">↗</span></Link>
            </div>
          ) : null}
          {resolved.length ? (
            <div className="tl-home-pulse__panel" data-testid="research-pulse-resolved">
              <h3>Expectations that came due</h3>
              {resolved.slice(0, 3).map((x) => <ExpectationResult key={x.id} item={x} who={<Link to={`/u/${encodeURIComponent(x.handle)}`}>{x.name}</Link>} />)}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
