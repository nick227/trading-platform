import { PageIdentity, ContentState } from '../../components/content/ContentBlocks'
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import ActivityFeed from '../../ui/ActivityFeed'
import { Chevron } from '../../ui/Disclosure'
import BotRow from '../../ui/BotRow'
import AlgorithmIdentity from '../../ui/AlgorithmIdentity'
import { EmergencyBanner, useEmergencyStop } from '../../ui/Safety'
import { useBotControls } from '../../ui/useBotControls'
import { ratioPct, sessionDate } from '../../ui/format'
import { loadBotsPage } from './botsApi'
import CompareBots from './compare/CompareBots'
import { strategyPresentation } from './strategyPresentation'
import PersonalAiTraderCard from '../ai/PersonalAiTraderCard'
import StrategyCard from '../strategies/StrategyCard'
import './bots-cards.css'


function Research({ research }) {
  const h = research.holdout
  const gap = h?.hitRate !== null && h?.hitRate !== undefined && h?.baselineRate !== null && h?.baselineRate !== undefined ? (h.hitRate - h.baselineRate) * 100 : null
  return (
    <div data-testid="featured-research">
      <h4>Research evidence</h4>
      <p className="tl-small m0">
        <strong>{research.model ?? 'Alpha Engine'}</strong>
        {research.horizon ? `, ${research.horizon} horizon` : ''}{research.observedAt ? `, ${sessionDate(research.observedAt, { year: true })}` : ''}.
      </p>
      {gap !== null && (
        <p className="tl-small" style={{ margin: '6px 0 0' }}>
          Correct predictions in a later test {ratioPct(h.hitRate)} vs {ratioPct(h.baselineRate)} always-predict-up comparison <span className={gap >= 0 ? 'tl-pos' : 'tl-neg'}>({gap >= 0 ? '+' : '−'}{Math.abs(gap).toFixed(1)} pts)</span>
        </p>
      )}
      <p className="tl-small" style={{ margin: '6px 0 0' }}>
        {research.edgeOverBaseline === true ? <span className="tl-verdict tl-verdict--edge">Above baseline</span>
          : research.edgeOverBaseline === false ? <span className="tl-verdict tl-verdict--noedge">Did not beat baseline</span> : null}
      </p>
      <p className="tl-small tl-muted" style={{ margin: '6px 0 0' }}>
        {h?.samples ? `${h.samples.toLocaleString()} later-test samples` : 'Later-test sample count unavailable'}
        {h?.start && h?.end ? `, ${sessionDate(h.start, { year: true })} – ${sessionDate(h.end, { year: true })}` : ''}.
        {research.genuineOutOfSample === false ? ' Test separation is not independently verified.' : ''}
        {research.mode === 'historical_replay' ? ' Historical replay research, separate from the results above.' : ''}
        {research.verified ? ' Evidence is digest-verified.' : ''} Research is an input you can test, not a recommendation.
      </p>
    </div>
  )
}

/** The public strategy card, plus this list's configuration action and research evidence. */
function StartingPoint({ f, symbolContext = null }) {
  const presentation = strategyPresentation(f)
  const customizeHref = `/bots/new?template=${encodeURIComponent(f.id)}${symbolContext ? `&ticker=${encodeURIComponent(symbolContext)}` : ''}`
  // The card reads the published strategy row; templates without one still get a card.
  const strategy = f.evidence ?? { templateId: f.id, name: f.name, description: f.description, tags: presentation.isAi ? ['ai'] : [], windows: {} }
  return (
    <li id={`featured-${f.id}`} data-testid="featured-bot">
      <StrategyCard
        strategy={strategy}
        symbolContext={symbolContext}
        recorded={f.recorded}
        actions={f.available
          ? <Link className="tl-btn tl-btn--secondary tl-btn--sm" to={customizeHref}>Customize</Link>
          : <span className="tl-small tl-muted">Not available to configure</span>}
      >
        {f.research && <section className="tl-strategy-catalog-card__evidence"><Research research={f.research} /></section>}
      </StrategyCard>
    </li>
  )
}

export default function BotsPage() {
  const location = useLocation()
  const searchParams = new URLSearchParams(location.search)
  const symbolContext = (searchParams.get('symbol') || searchParams.get('ticker') || '').trim().toUpperCase() || null
  const [state, setState] = useState({ loading: true })
  const [open] = useState(() => searchParams.get('featured') || searchParams.get('strategy') || searchParams.get('template'))
  const [personalOpen, setPersonalOpen] = useState(false)
  const [personalStatus, setPersonalStatus] = useState(null)
  const { stop, clear } = useEmergencyStop()
  const controls = useBotControls((fn) => setState((s) => ({ ...s, data: { ...s.data, myBots: fn(s.data.myBots) } })))

  useEffect(() => {
    let live = true
    loadBotsPage().then((data) => live && setState({ loading: false, data }))
    return () => { live = false }
  }, [])

  useEffect(() => {
    if (state.loading) return
    const id = open ? `featured-${open}` : location.hash.replace('#', '')
    if (id) document.getElementById(id)?.scrollIntoView?.({ block: 'start' })
  }, [state.loading]) // eslint-disable-line react-hooks/exhaustive-deps

  const d = state.data
  const hasBots = d?.myBots?.length > 0
  const createBotHref = `/bots/new${symbolContext ? `?ticker=${encodeURIComponent(symbolContext)}` : ''}`

  return (
    <main className="tl-page tl-bots-page" aria-busy={state.loading}>
      <EmergencyBanner stop={stop} onClear={clear} />
      <div className="tl-bots-page__header">
        <h1>Strategies</h1>
        <Link to={createBotHref} className="tl-btn tl-btn--primary">Add bot</Link>
      </div>
      {state.loading ? (
        <div aria-hidden="true" data-testid="bots-loading">
          {[0, 1, 2, 3].map((i) => <span key={i} className="tl-skel" style={{ height: 72, marginTop: i ? 12 : 0 }} />)}
        </div>
      ) : (
        <>
          {(hasBots || d.myBotsError) && (
            <section className="tl-bots-page__section" id="mine" aria-labelledby="my-bots-title">
              <div className="tl-section-head">
                <h2 className="tl-section-title" id="my-bots-title">My bots<span className="tl-count">{d.myBots.length}</span></h2>
              </div>
              {d.myBotsError
                ? <div className="tl-notice tl-notice--error" role="alert" style={{ marginTop: 16 }}>{d.myBotsError}</div>
                : <ul className="tl-list tl-machine-list">{d.myBots.map((b) => <BotRow key={b.id} bot={b} busy={Boolean(controls.busy[b.id])} error={controls.errors[b.id]} onToggle={controls.toggle} from="bots" />)}</ul>}
              {!d.myBotsError && d.myBots.length > 1 && (
                <details className="tl-flow-card" style={{ marginTop: 18 }} data-testid="bots-compare-disclosure">
                  <summary><strong>Inspect details · Side-by-side bot comparison</strong></summary>
                  <div style={{ marginTop: 12 }}><CompareBots /></div>
                </details>
              )}
            </section>
          )}

          <section className="tl-bots-page__section" aria-labelledby="featured-title">
            <div className="tl-section-head">
              <h2 className="tl-section-title" id="featured-title">Available strategies</h2>
              
            </div>
            {d.featuredError ? (
              <div className="tl-notice tl-notice--error" role="alert" style={{ marginTop: 16 }}>{d.featuredError}</div>
            ) : (
              <>

                {d.featured.length === 0 && <ContentState title="No starter strategies available" description="There are no published strategies to customize right now." />}
                <ul className="tl-strategy-catalog" aria-label="Available strategies">
                  {d.featured.map((f) => <StartingPoint key={f.id} f={f} symbolContext={symbolContext} />)}
                </ul>
                <ul className="tl-strategy-grid" style={{ marginTop: 16 }}>
                  <li className="tl-strategy-card" data-testid="personal-ai-strategy">
                    <button type="button" className="tl-strategy-card__trigger" aria-expanded={personalOpen} onClick={() => setPersonalOpen(value => !value)}>
                      <span className="tl-strategy-card__icon is-ai" aria-hidden="true">✦</span>
                      <span className="tl-strategy-card__copy">
                        <span className="tl-strategy-card__title">Personal AI Stock Trader</span>
                        <span className="tl-strategy-card__description">Researches stocks based on your preferred sectors, risk settings, and trade approval preferences.</span>
                      </span>
                      <span className="tl-strategy-card__meta">
                        <span className="tl-strategy-card__type">AI-powered</span>
                        {personalStatus?.status === 'unavailable' && <span className="tl-strategy-card__unavailable">Currently unavailable</span>}
                        <span className="tl-strategy-card__more">{personalOpen ? 'Hide details' : 'View details'} <Chevron open={personalOpen} /></span>
                      </span>
                    </button>
                    {personalOpen && <div className="tl-strategy-card__details">
                      <PersonalAiTraderCard onStatusChange={setPersonalStatus} />
                      {personalStatus?.status === 'unavailable' &&
                        <p className="tl-small tl-muted">Personal AI Trader settings are temporarily unavailable.</p>}
                    </div>}
                  </li>
                </ul>
              </>
            )}
          </section>

          {hasBots && (
            <section className="tl-bots-page__section" id="activity" aria-labelledby="activity-title">
              <div className="tl-section-head">
                <h2 className="tl-section-title" id="activity-title">Activity</h2>
              </div>
              <ActivityFeed items={d.decisions} limit={12} routine="summary" testId="decision-list" empty="Nothing has happened yet." />
            </section>
          )}
        </>
      )}
    </main>
  )
}
