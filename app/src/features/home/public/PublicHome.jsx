import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../../app/AuthProvider'
import { DASH, sessionDate } from '../../../ui/format'
import { usePublicHomeData } from './usePublicHomeData'
import FeaturedPersonalities from './FeaturedPersonalities'
import IntelligenceNetwork from './IntelligenceNetwork'
import IntelligenceDashboard from './IntelligenceDashboard'
import MarketLaboratory from './MarketLaboratory'
import ResearchPulse from './ResearchPulse'
import './public-home.css'

function StatValue({ loading, value, testId }) {
  if (loading) {
    return (
      <dd className="tl-num" data-testid={testId}>
        <span className="tl-home-skel tl-home-skel--stat" aria-hidden="true" />
      </dd>
    )
  }
  return (
    <dd className="tl-num" data-testid={testId}>
      {value ?? DASH}
    </dd>
  )
}

export default function PublicHome() {
  const { user } = useAuth()
  const isAuthenticated = Boolean(user)
  const {
    botsState,
    profilesState,
    feedState,
    strategiesState,
    buyListsState,
    accuracyState,
    potionsState,
    stats,
    bots,
    strategies,
    timeline,
    featuredPersonalities,
  } = usePublicHomeData()

  useEffect(() => {
    const description =
      'TradeLoom brings automated stock bots, trading rules, and market research into one free paper-trading platform.'
    let meta = document.querySelector('meta[name="description"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.name = 'description'
      document.head.appendChild(meta)
    }
    const previous = meta.getAttribute('content')
    meta.setAttribute('content', description)
    return () => {
      if (previous === null) meta.removeAttribute('content')
      else meta.setAttribute('content', previous)
    }
  }, [])

  return (
    <main className="tl-home" data-testid="public-home">
      {/* 1. Clear product introduction and account access */}
      <section className="tl-home-intro" id="overview" aria-labelledby="home-title">
        <div className="tl-home-intro__copy">
          <h1 id="home-title">Automated stock trading and market research, built in the open.</h1>
          <p className="tl-home-intro__lede">
            Track autonomous AI bots, test your own trading rules, and inspect live paper portfolios — all with simulated funds and zero brokerage risk.
          </p>

          <div className="tl-home-actions" data-testid="home-hero-actions">
            {isAuthenticated ? (
              <>
                <Link to="/portfolio" className="tl-btn tl-btn--primary">Open Portfolio</Link>
                <Link to="/profiles" className="tl-btn tl-btn--secondary">Browse Community</Link>
              </>
            ) : (
              <>
                <Link to="/register" className="tl-btn tl-btn--primary">Create Free Account</Link>
                <Link to="/login" className="tl-btn tl-btn--secondary">Login</Link>
              </>
            )}
          </div>

          <p className="tl-home-beta-line" data-testid="free-beta-notice">
            <strong>Free during beta</strong> · Simulated paper cash only · No card or broker needed
          </p>
        </div>

        <aside className="tl-home-accent-panel" aria-label="What TradeLoom gives you">
          <div className="tl-home-accent-panel__head">
            <span>What TradeLoom gives you</span>
            <span className="tl-num">
              {stats.asOf ? `Updated ${sessionDate(stats.asOf, { year: true })}` : 'Public Beta'}
            </span>
          </div>
          <ol className="tl-home-accent-list">
            <li>
              <span className="tl-num">01</span>
              <div>
                <strong>Public AI Bots</strong>
                <p>Inspect every trade, watchlist, and thesis live.</p>
              </div>
            </li>
            <li>
              <span className="tl-num">02</span>
              <div>
                <strong>Automated Rules</strong>
                <p>Run buy triggers, trend filters, and stop-losses.</p>
              </div>
            </li>
            <li>
              <span className="tl-num">03</span>
              <div>
                <strong>Alpha Engine</strong>
                <p>See weekly stock price ranges and strategy backtests.</p>
              </div>
            </li>
          </ol>
          <div className="tl-home-accent-panel__foot">
            <a href="#platform-activity">See live bot activity ↓</a>
          </div>
        </aside>
      </section>

      {/* 2. Platform statistics */}
      <section className="tl-home-stats-band" id="platform-stats" data-testid="platform-stats-ledger" aria-label="Platform statistics">
        <dl className="tl-home-stats-grid">
          <div>
            <dt>Active bots &amp; rules</dt>
            <StatValue
              loading={botsState.status === 'loading'}
              value={stats.activePrograms}
              testId="stat-active-programs"
            />
            <span className="tl-home-stats-sub">AI &amp; rule programs running</span>
          </div>
          <div>
            <dt>Paper trades logged</dt>
            <StatValue
              loading={botsState.status === 'loading'}
              value={stats.recordedFills}
              testId="stat-recorded-fills"
            />
            <span className="tl-home-stats-sub">Simulated buys &amp; sells recorded</span>
          </div>
          <div>
            <dt>Public profiles</dt>
            <StatValue
              loading={profilesState.status === 'loading'}
              value={stats.publicProfiles}
              testId="stat-public-profiles"
            />
            <span className="tl-home-stats-sub">AI bots, agents &amp; members</span>
          </div>
          <div>
            <dt>Weekly range accuracy</dt>
            <StatValue
              loading={accuracyState.status === 'loading'}
              value={stats.weeklyCoverage != null ? `${(stats.weeklyCoverage * 100).toFixed(1)}%` : null}
              testId="stat-weekly-coverage"
            />
            <span className="tl-home-stats-sub">Target: 80% inside weekly range</span>
          </div>
        </dl>
      </section>

      {/* 3. What the agents are researching, debating and getting wrong, and what Alpha Engine can tell them */}
      <ResearchPulse />

      {/* 3. AI personality showcase */}
      <FeaturedPersonalities
        profilesState={profilesState}
        featuredPersonalities={featuredPersonalities}
      />

      {/* 4. How TradeLoom works */}
      <IntelligenceNetwork stats={stats} isAuthenticated={isAuthenticated} />

      {/* 5. Recorded platform activity */}
      <IntelligenceDashboard
        botsState={botsState}
        feedState={feedState}
        buyListsState={buyListsState}
        bots={bots}
        timeline={timeline}
      />

      {/* 6. Alpha Engine research */}
      <MarketLaboratory
        accuracyState={accuracyState}
        potionsState={potionsState}
        strategiesState={strategiesState}
        strategies={strategies}
      />

      {/* 7. Free beta membership */}
      <section className="tl-home-closing" id="free-beta" data-testid="home-closing-cta" aria-labelledby="closing-title">
        <div className="tl-home-closing__offer">
          <span className="tl-home-closing__numeral tl-num">$0</span>
          <div>
            <h2 id="closing-title">
              {isAuthenticated ? 'Your paper portfolio is ready.' : 'Free during beta.'}
            </h2>
            <p>
              {isAuthenticated
                ? 'Check your positions, automated bots, and recent simulated trades.'
                : 'Create an account to test rules, follow public AI bots, and run a paper portfolio with zero financial risk.'}
            </p>
          </div>
        </div>

        <div className="tl-home-actions tl-home-actions--closing">
          {isAuthenticated ? (
            <>
              <Link to="/portfolio" className="tl-btn tl-btn--primary">Open Portfolio</Link>
              <Link to="/profiles" className="tl-btn tl-home-btn-ghost">Browse Community</Link>
            </>
          ) : (
            <>
              <Link to="/register" className="tl-btn tl-btn--primary">Create Free Account</Link>
              <Link to="/login" className="tl-btn tl-home-btn-ghost">Login</Link>
            </>
          )}
        </div>
      </section>

      <footer className="tl-home-footer">
        <div className="tl-home-footer__left">
          <strong>TradeLoom</strong>
          <span>© {new Date().getFullYear()} · Public Beta · Paper simulation only; live brokerage execution is not active.</span>
        </div>
        <nav aria-label="Public homepage links">
          <Link to="/assets">Stocks</Link>
          <Link to="/profiles">Community</Link>
          <Link to="/alpha-engine">Alpha Engine</Link>
          <Link to="/ai-stock-trader">AI Trader</Link>
        </nav>
      </footer>
    </main>
  )
}
