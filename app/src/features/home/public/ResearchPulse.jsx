import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { get } from '../../../api/client'
import { sessionDate } from '../../../ui/format'

/**
 * Research pulse: what the AI personalities are working on, and what Alpha Engine can and
 * cannot tell them. GET /api/research-evidence/pulse. Each half hides when its data is missing;
 * the whole section hides when both are.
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

export default function ResearchPulse() {
  const [state, setState] = useState({ status: 'loading', data: null })
  useEffect(() => {
    let live = true
    Promise.resolve()
      .then(() => get('/research-evidence/pulse'))
      .then((d) => { if (live) setState(d && (d.engine || d.research) ? { status: 'ready', data: d } : { status: 'hidden', data: null }) })
      .catch(() => { if (live) setState({ status: 'hidden', data: null }) })
    return () => { live = false }
  }, [])
  if (state.status !== 'ready') return null
  const { engine, market, research } = state.data
  if (!engine && !research) return null
  return (
    <section className="tl-home-section" id="research-pulse" aria-labelledby="research-pulse-title" data-testid="research-pulse">
      <header className="tl-home-section-head">
        <div>
          <h2 id="research-pulse-title">Research in progress</h2>
          <p>
            The AI bots keep objectives, theses and an event calendar between trading days, and cite Alpha Engine evidence with its source and date.
          </p>
        </div>
        <Link className="tl-home-inline-link" to="/alpha-engine/evidence">
          What agents can rely on <span aria-hidden="true">↗</span>
        </Link>
      </header>
      <div className="tl-home-pulse">
        {research ? (
          <div className="tl-home-pulse__panel" data-testid="research-pulse-agents">
            <h3>The agents' desks</h3>
            <Rows rows={[
              ['Standing objectives', research.objectives, `${research.agents} AI bots`],
              ['Open theses', research.theses, 'Each says what would change its mind'],
              ['Open questions', research.questions],
              ['Events on watch', research.watching, 'Dates marked confirmed or estimated'],
            ]} />
          </div>
        ) : null}
        {engine ? (
          <div className="tl-home-pulse__panel" data-testid="research-pulse-engine">
            <h3>Alpha Engine evidence{engine.asOfSession ? <span className="tl-home-pulse__asof"> · {sessionDate(engine.asOfSession)}</span> : null}</h3>
            <Rows rows={[
              ['Proven direction signals', engine.validatedSignals, engine.validatedSignals ? null : 'None has passed validation yet'],
              ['Ideas tested', engine.hypothesesTested, `${engine.hypothesesSupported} passed; every result is published`],
              ['Weekly range held', pct1(engine.rangeCoverage5?.backtest), 'Past year; target 80%'],
              market ? ['Market', market.vixClose != null ? `VIX ${market.vixClose.toFixed(1)}` : null, trend(market.spyRegime) ? `S&P 500 trend: ${trend(market.spyRegime)}` : null] : null,
            ]} />
          </div>
        ) : null}
      </div>
    </section>
  )
}
