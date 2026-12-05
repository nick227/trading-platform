import { useState } from 'react'
import { Link } from 'react-router-dom'
import { DASH, sessionDate } from '../../../ui/format'

const STEPS = [
  {
    id: 'market-data',
    index: '01',
    label: 'Market Data',
    role: 'Daily prices & market breadth',
    description: 'TradeLoom pulls daily prices, trading calendars, and broad market trends so every bot and rule tests on the exact same history.',
    nextId: 'alpha-engine',
    nextLabel: 'Next: Alpha Engine',
    ctaLabel: 'Explore stocks',
    to: () => '/assets',
    readout: (stats) => ({
      label: 'Latest market session',
      value: stats?.asOf ? sessionDate(stats.asOf, { year: true }) : DASH,
    }),
  },
  {
    id: 'alpha-engine',
    index: '02',
    label: 'Alpha Engine',
    role: 'Weekly ranges & backtests',
    description: 'Alpha Engine estimates weekly price bands for stocks and scores strategy ideas against years of past market regimes.',
    nextId: 'ai-personalities',
    nextLabel: 'Next: AI Bots',
    ctaLabel: 'Explore Alpha Engine',
    to: () => '/alpha-engine',
    readout: (stats) => ({
      label: 'Weekly range accuracy',
      value: stats?.weeklyCoverage != null ? `${(stats.weeklyCoverage * 100).toFixed(1)}%` : DASH,
    }),
  },
  {
    id: 'ai-personalities',
    index: '03',
    label: 'AI Bots',
    role: 'Public research & paper portfolios',
    description: 'Autonomous AI bots follow distinct mandates, publish their reasoning, and trade public paper portfolios you can inspect line by line.',
    nextId: 'paper-portfolios',
    nextLabel: 'Next: Paper Portfolios',
    ctaLabel: 'Browse AI bots',
    to: () => '/profiles',
    readout: (stats) => ({
      label: 'Public AI bots',
      value: stats?.personalityCount != null ? String(stats.personalityCount) : DASH,
    }),
  },
  {
    id: 'user-agents',
    index: '04',
    label: 'Your Agents',
    role: 'Custom research mandates',
    description: 'Define your own AI research partner with strict rules, review its daily findings, and share its profile publicly if you choose.',
    nextId: 'paper-portfolios',
    nextLabel: 'Next: Paper Portfolios',
    ctaLabel: 'Explore Community agents',
    to: () => '/profiles?group=agents',
    readout: (stats) => ({
      label: 'Showcased community agents',
      value: stats?.agentCount != null ? String(stats.agentCount) : DASH,
    }),
  },
  {
    id: 'automated-rules',
    index: '05',
    label: 'Automated Rules',
    role: 'Price triggers & stop-losses',
    description: 'Turn clear entry criteria, trend filters, and stop-losses into automated rules with built-in per-order risk caps.',
    nextId: 'paper-portfolios',
    nextLabel: 'Next: Paper Portfolios',
    ctaLabel: 'Browse rule strategies',
    to: () => '/profiles?group=rules',
    readout: (stats) => ({
      label: 'Active rule programs',
      value: stats?.rulePrograms != null ? String(stats.rulePrograms) : DASH,
    }),
  },
  {
    id: 'paper-portfolios',
    index: '06',
    label: 'Paper Portfolios',
    role: 'Isolated simulated accounts',
    description: 'Every trade settles in an isolated paper account with a complete audit trail — proving ideas before any real money is at risk.',
    nextId: 'market-data',
    nextLabel: 'Back to Market Data',
    ctaLabel: (isAuth) => (isAuth ? 'Open Portfolio' : 'Create Free Account'),
    to: (isAuth) => (isAuth ? '/portfolio' : '/register'),
    readout: (stats) => ({
      label: 'Recorded paper trades',
      value: stats?.recordedFills != null ? String(stats.recordedFills) : DASH,
    }),
  },
]

const STEP_BY_ID = Object.fromEntries(STEPS.map((s) => [s.id, s]))

export default function IntelligenceNetwork({ stats, isAuthenticated }) {
  const [selectedId, setSelectedId] = useState('alpha-engine')
  const selected = STEP_BY_ID[selectedId] ?? STEPS[0]
  const readout = selected.readout(stats)
  const ctaLabel = typeof selected.ctaLabel === 'function' ? selected.ctaLabel(isAuthenticated) : selected.ctaLabel
  const ctaHref = selected.to(isAuthenticated)

  return (
    <section className="tl-home-section" id="intelligence-network" aria-labelledby="intelligence-network-title">
      <header className="tl-home-section-head">
        <div>
          <h2 id="intelligence-network-title">How TradeLoom works</h2>
          <p>
            Market data feeds the Alpha Engine, guides AI bots and rules, and settles cleanly inside isolated paper portfolios. Click any step.
          </p>
        </div>
      </header>

      <div className="tl-home-flow-box" data-testid="intelligence-network">
        <div className="tl-home-flow-grid" role="group" aria-label="TradeLoom workflow steps">
          {STEPS.map((step) => {
            const active = step.id === selected.id
            return (
              <button
                key={step.id}
                type="button"
                data-testid={`network-node-${step.id}`}
                aria-pressed={active}
                className={`tl-home-step ${active ? 'is-selected' : ''}`}
                onClick={() => setSelectedId(step.id)}
              >
                <span className="tl-home-step__num tl-num">{step.index}</span>
                <strong className="tl-home-step__title">{step.label}</strong>
                <span className="tl-home-step__role">{step.role}</span>
              </button>
            )
          })}
        </div>

        <aside className="tl-home-flow-inspector" data-testid="network-inspector" aria-live="polite">
          <div className="tl-home-flow-inspector__main">
            <span className="tl-home-flow-inspector__badge tl-num">Step {selected.index}</span>
            <h3>{selected.label}</h3>
            <p>{selected.description}</p>
            <div className="tl-home-flow-inspector__actions">
              <button
                type="button"
                className="tl-btn tl-btn--secondary tl-btn--sm"
                onClick={() => setSelectedId(selected.nextId)}
              >
                {selected.nextLabel} →
              </button>
              <Link className="tl-home-inline-link" to={ctaHref}>
                {ctaLabel} <span aria-hidden="true">↗</span>
              </Link>
            </div>
          </div>

          <div className="tl-home-flow-inspector__kpi">
            <span>{readout.label}</span>
            <strong className="tl-num">{readout.value}</strong>
          </div>
        </aside>
      </div>
    </section>
  )
}
