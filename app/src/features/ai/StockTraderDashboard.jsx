import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { get } from '../../api/client'
import { useAuth } from '../../app/AuthProvider'
import { authPath, locationPath } from '../../app/authDestination'
import pageTitleService from '../../services/pageTitleService'
import { money, signedMoney, ratioPct, sessionDate, shares, dateTime, tone } from '../../ui/format'
import { evidenceLines } from '../../ui/evidenceText'
import { buildFlagshipNarrativeSummary } from '../../ui/narrativeSummaries'
import { SectionHead } from '../../ui/research/kit'
import { AiAnalystRoster } from './AiTraderShowcase'
import PersonalAiTraderCard from './PersonalAiTraderCard'
import TraderCandidateEvidence from './TraderCandidateEvidence'
import TraderStoryOverview from './TraderStoryOverview'
import TraderEquityHistory from './TraderEquityHistory'
import TraderDecisionJournal from './TraderDecisionJournal'
import PortfolioIntelligencePanel from './PortfolioIntelligencePanel'
import PerformanceIntelligencePanel from './PerformanceIntelligencePanel'
import { PositionThesisNotes } from './PositionThesisNotes'
import { AiBotBrief } from './AiBotBrief'
import '../../styles/research.css'

const VIEWS = [
  { id: 'overview', label: 'Overview' },
  { id: 'research', label: 'Research' },
  { id: 'decisions', label: 'Decisions' },
  { id: 'trades', label: 'Trades & holdings' },
]

function Stat({ label, value, detail }) {
  return <div className="tl-stat"><dt>{label}</dt><dd>{value}<small>{detail}</small></dd></div>
}

function PaperSimulationSection({ data, state, refresh }) {
  const [view, setView] = useState('overview')
  return (
    <section className="rk-section" aria-labelledby="ai-paper-head">
      <h2 id="ai-paper-head" className="tl-visually-hidden">Paper-trading records</h2>

      <div className="tl-ai-selected__actions">
        <div className="tl-ai-view-nav" role="group" aria-label="Paper simulation records">
          {VIEWS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={view === item.id ? 'tl-ai-view-nav__button is-active' : 'tl-ai-view-nav__button'}
              aria-pressed={view === item.id}
              onClick={() => setView(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="tl-btn tl-btn--secondary tl-ai-refresh"
          disabled={state.status === 'loading'}
          onClick={refresh}
        >
          Refresh records
        </button>
      </div>

      {state.status === 'loading' && (
        <div className="tl-ai-selected__empty" role="status">
          Loading the latest available paper-trading records…
        </div>
      )}
      {state.status === 'error' && (
        <div className="tl-ai-selected__empty" role="alert">
          Paper-trading data is temporarily unavailable. Retry to see verified results.
        </div>
      )}
      {state.status === 'ready' && data?.brief && <AiBotBrief brief={data.brief} />}
      {state.status === 'ready' && data?.status === 'not_initialized' && (
        <div className="tl-ai-selected__empty" data-testid="flagship-uninitialized">
          <h4>No activity recorded yet</h4>
          <p>
            No recorded paper-trading decisions or fills are published for this window yet. Activity and simulated holdings will appear here once recorded.
          </p>
        </div>
      )}
      {state.status === 'ready' && data && data.status !== 'not_initialized' && (
        <>
          {view === 'overview' && (
            <>
              <TraderStoryOverview data={data} />
              {buildFlagshipNarrativeSummary(data) && (
                <p className="tl-ai-selected__record" data-testid="flagship-narrative-summary">
                  {buildFlagshipNarrativeSummary(data)}
                </p>
              )}
              <TraderEquityHistory intelligence={data.performanceIntelligence} initialCapital={data.capitalAllocated} />
              <details className="tl-ai-selected__details">
                <summary>Detailed performance and comparisons</summary>
                <section className="tl-section" id="ai-trader-history" aria-label="Paper portfolio performance">
                  <h4>Paper performance</h4>
                  {data.universePolicy && (
                    <span className="tl-tag" data-testid="flagship-universe-policy">
                      {data.universePolicy.dynamicDiscoveryEnabled
                        ? `Dynamic universe (${data.universePolicy.baseSymbolsCount} core + up to ${data.universePolicy.maxPromotions} promoted)`
                        : `Curated universe (${data.universePolicy.baseSymbolsCount} core)`}
                    </span>
                  )}
                  <dl className="tl-stats tl-stats--3 tl-stat-grid--flush" data-testid="flagship-performance">
                    <Stat label="Allocated paper capital" value={money(data.capitalAllocated)} detail="Simulated" />
                    <Stat
                      label="Total P&L"
                      value={signedMoney(data.performance?.totalPnl)}
                      detail={data.performance ? 'From recorded fills and available marks' : 'No verified fills yet'}
                    />
                    <Stat
                      label="Filled executions"
                      value={data.performance?.fillCount ?? '—'}
                      detail={data.performance ? 'Recorded paper fills' : 'No verified fills yet'}
                    />
                  </dl>
                </section>
                {data.performanceIntelligence && <PerformanceIntelligencePanel intelligence={data.performanceIntelligence} />}
                {data.portfolioIntelligence && <PortfolioIntelligencePanel intelligence={data.portfolioIntelligence} />}
              </details>
            </>
          )}
          {view === 'research' && (
            <>
              {data.discovery && <TraderCandidateEvidence discovery={data.discovery} research={data.research} />}
              <section className="tl-section" aria-labelledby="flagship-research-heading">
                <div className="tl-section-head">
                  <h2 id="flagship-research-heading" className="tl-section-title">Simulated decisions and evidence</h2>
                </div>
                {!data.research?.length ? (
                  <p data-testid="flagship-no-research">No completed AI research cycle has been recorded.</p>
                ) : (
                  <div className="tl-ai-feed">
                    {data.research.map((cycle) => {
                      const evidence = evidenceLines(cycle.evidenceReferences)
                      return (
                        <article key={cycle.id} className="tl-card tl-card-shell tl-card-shell--compact">
                          <h3>Research · {sessionDate(cycle.asOfSession, { year: true })}</h3>
                          <p className="tl-small tl-muted">{cycle.model || 'Model unavailable'} · Generated {dateTime(cycle.createdAt)}</p>
                          {cycle.marketSummary && <p>{cycle.marketSummary}</p>}
                          {evidence.length > 0 && <ul className="tl-backtest-notes">{evidence.map((line) => <li key={line}>{line}</li>)}</ul>}
                          {cycle.investigation && (
                            <details className="tl-flow-card" data-testid="flagship-investigation">
                              <summary><strong>Inspect AI investigation details</strong>{cycle.investigation.focus ? ` · ${cycle.investigation.focus}` : ''}</summary>
                              <p className="tl-small tl-muted" style={{ marginTop: '0.4rem' }}>
                                Read-only tools: {cycle.investigation.toolsUsed?.length ? cycle.investigation.toolsUsed.join(', ').replaceAll('_', ' ') : 'None requested'} ·
                                Tool requests: {cycle.investigation.toolCalls} · Model calls: {cycle.investigation.modelCalls} · Earlier cycles reviewed: {cycle.investigation.priorResearchCycles}
                              </p>
                            </details>
                          )}
                          <div className="tl-ai-decisions">
                            {cycle.decisions.map((decision) => (
                              <div key={decision.symbol} className="tl-flow-card">
                                <p>
                                  <strong>{decision.symbol}</strong> ·{' '}
                                  <span className={decision.action === 'BUY' ? 'tl-pos' : decision.action === 'SELL' ? 'tl-neg' : 'tl-muted'}>
                                    {decision.action}
                                  </span>{' '}
                                  · Model conviction {ratioPct(decision.confidence, 0)}
                                </p>
                                {decision.thesis && <p>{decision.thesis}</p>}
                                {decision.evidence?.length > 0 && (
                                  <ul className="tl-backtest-notes">{decision.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
                                )}
                                {decision.risks?.length > 0 && <p className="tl-small">Risks: {decision.risks.join('; ')}</p>}
                              </div>
                            ))}
                          </div>
                        </article>
                      )
                    })}
                  </div>
                )}
                <p className="tl-section-note">
                  Model conviction is not a calibrated probability of profit. Research proposals are not execution confirmations.
                </p>
              </section>
            </>
          )}
          {view === 'decisions' && (
            <TraderDecisionJournal research={data.research} orders={data.orders} intelligence={data.performanceIntelligence} />
          )}
          {view === 'trades' && (
            <>
              <section className="tl-section" aria-label="Open paper positions">
                <div className="tl-section-head"><h2 className="tl-section-title">Holdings</h2></div>
                {!data.positions?.length ? (
                  <p data-testid="flagship-no-positions">No open paper positions.</p>
                ) : (
                  <details className="tl-flow-card" open={data.positions.length <= 5}>
                    <summary><strong>Inspect holdings ({data.positions.length})</strong></summary>
                    <table className="tl-table" style={{ marginTop: '0.5rem' }} data-testid="flagship-holdings">
                      <thead><tr><th>Symbol</th><th className="r">Shares</th><th className="r">Last close</th><th className="r">Market value</th><th className="r">P&amp;L</th></tr></thead>
                      <tbody>
                        {data.positions.map((p) => (
                          <tr key={p.symbol}>
                            <td className="tl-sym">{p.symbol}</td>
                            <td className="r">{shares(p.quantity)}</td>
                            <td className="r">{money(p.lastPrice)}<span className="tl-sub">{sessionDate(p.asOfSession)}</span></td>
                            <td className="r">{money(p.marketValue)}</td>
                            <td className={`r ${tone(p.unrealizedPnl)}`}>{signedMoney(p.unrealizedPnl)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                )}
                <PositionThesisNotes positions={data.positions} theses={data.positionTheses} />
              </section>
              <section className="tl-section" aria-label="Recent paper orders">
                <div className="tl-section-head"><h2 className="tl-section-title">Order history</h2></div>
                {!data.orders?.length ? (
                  <p data-testid="flagship-no-orders">No simulated orders have been recorded.</p>
                ) : (
                  <details className="tl-flow-card">
                    <summary><strong>Inspect details · Recorded paper orders ({data.orders.length})</strong></summary>
                    <table className="tl-table" style={{ marginTop: '0.5rem' }} data-testid="flagship-orders">
                      <thead><tr><th>Symbol</th><th>Direction</th><th>Status</th><th className="r">Shares</th><th className="r">Fill price</th></tr></thead>
                      <tbody>
                        {data.orders.map((o) => (
                          <tr key={o.id}>
                            <td className="tl-sym">{o.symbol}</td>
                            <td>{o.direction}</td>
                            <td>{o.status}</td>
                            <td className="r">{shares(o.filledQuantity ?? o.quantity)}</td>
                            <td className="r">{money(o.filledPrice)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                )}
              </section>
            </>
          )}
        </>
      )}
      <p className="tl-ai-selected__record">
        Simulated paper-trading records only. Proposals are not confirmed executions, and historical results do not guarantee future returns.
      </p>
    </section>
  )
}

/** The flagship AI bot's full paper-trading record: its own page, linked from Analysts. */
export function AnalystsPaperTradingPage() {
  const [state, setState] = useState({ status: 'loading', data: null })
  useEffect(() => {
    pageTitleService.setTitle('Paper trading from the research — Analysts')
  }, [])
  const refresh = useCallback(() => {
    setState((s) => ({ ...s, status: 'loading' }))
    get('/public/ai-stock-trader')
      .then((data) => setState({ status: 'ready', data }))
      .catch(() => setState({ status: 'error', data: null }))
  }, [])
  useEffect(() => { refresh() }, [refresh])
  return (
    <main className="rk-page rk-ai-page" data-testid="flagship-ai-dashboard">
      <Link className="rk-back" to="/analysts">← Analysts</Link>
      <header className="rk-front__masthead">
        <h1 className="rk-display-l">Paper trading from the research</h1>
        <p className="rk-dek">TradeLoom’s flagship AI bot trades a simulated account from the analysts’ research. Every decision and fill is recorded, losses included.</p>
      </header>
      <PaperSimulationSection data={state.data} state={state} refresh={refresh} />
    </main>
  )
}

export default function StockTraderDashboard() {
  const { user, sessionLoading } = useAuth() || {}
  const here = locationPath(useLocation())
  const [selectedHandle, setSelectedHandle] = useState('victor')
  const [pulse, setPulse] = useState(null)
  useEffect(() => {
    pageTitleService.setTitle('Analysts — Eight independent AI analysts')
  }, [])

  useEffect(() => {
    let live = true
    Promise.resolve()
      .then(() => get('/public/profiles/research-pulse'))
      .then((d) => { if (live && d) setPulse(d) })
      .catch(() => {})
    return () => { live = false }
  }, [])

  // On a phone the focus panel sits below all eight cards: bring the selection into view.
  const selectAnalyst = (handle) => {
    setSelectedHandle(handle)
    if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 640px)').matches) {
      requestAnimationFrame(() => document.querySelector('[data-testid="ai-analyst-focus"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    }
  }
  const perspectives = pulse?.perspectives ?? []
  const publications = pulse?.publications ?? []

  return (
    <main className="rk-page rk-ai-page" data-testid="analysts-page">
      <header className="rk-front__masthead">
        <p className="rk-kicker">Eight independent AI personalities</p>
        <h1 className="rk-display-l">Analysts</h1>
        <p className="rk-dek">
          Each analyst has one research method, keeps a standing outlook and publishes findings you can check over time.
        </p>
      </header>

      <AiAnalystRoster
        selectedHandle={selectedHandle}
        onSelect={selectAnalyst}
        perspectives={perspectives}
        publications={publications}
      />

      <section className="rk-section" aria-labelledby="ai-method-head" data-testid="analysts-method">
        <SectionHead id="ai-method-head" title="How their work is checked" />
        <ul className="rk-ai__method">
          <li>Each finding cites its evidence and states its limits. <Link to="/research">Read the research →</Link></li>
          <li>Analysts challenge one another’s conclusions in public. <Link to="/profiles">See the research network →</Link></li>
          <li>Measurable expectations are graded by Alpha Engine, misses included. <Link to="/research/accuracy">Analyst track record →</Link></li>
        </ul>
      </section>

      <section className="rk-section" aria-labelledby="ai-paper-head" data-testid="analysts-paper-trading">
        <SectionHead id="ai-paper-head" title="Paper trading from the research" />
        <p className="rk-meta">A flagship AI bot trades a simulated account from this research; every decision and fill is recorded. <Link className="rk-link" to="/analysts/paper-trading">See its record →</Link></p>
      </section>

      <section className="rk-section" id="personal-ai-trader" aria-labelledby="ai-personal-head">
        <SectionHead id="ai-personal-head" title="Your personal AI bot" />
        <p className="rk-meta">Researches the sectors you choose and proposes paper trades for your approval. Paper money only.</p>
        {!user && !sessionLoading && (
          <div className="rk-front__actions">
            <Link className="rk-btn rk-btn--primary" to={authPath(here, 'register')}>Create free account</Link>
            <Link className="rk-link" to={authPath(here, 'login')}>Sign in →</Link>
          </div>
        )}
        {user && (
          <div className="tl-ai-personal-detail">
            <PersonalAiTraderCard />
          </div>
        )}
      </section>
    </main>
  )
}
