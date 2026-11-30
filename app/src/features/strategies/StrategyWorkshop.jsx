import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ContentState } from '../../components/content/ContentBlocks'
import { loadStrategyCatalog } from '../bots/botsApi'
import { strategyPresentation } from '../bots/strategyPresentation'
import { strategyDisplayName } from '../../ui/strategyPresentation'
import './strategy-workshop.css'

const PERSONAL_AI_HREF = '/ai-stock-trader#personal-ai-trader'

/** One strategy: a title and View details lead to its page; Add this bot starts a bot from it. */
function StrategyItem({ id, testId, title, description, isAi, typeLabel, detailHref, addHref, unavailable = null }) {
  const titleId = `strategy-title-${id}`
  return (
    <li className="tl-strategy-card" data-testid={testId}>
      <div className="tl-strategy-card__body">
        <div className='row justify-start'>
        <span className={`tl-strategy-card__icon ${isAi ? 'is-ai' : ''}`} aria-hidden="true">{isAi ? '✦' : '↗'}</span>
        <h3 className="tl-strategy-card__title" id={titleId}><Link to={detailHref}>{title}</Link></h3>
        </div>
        <div className="tl-strategy-card__copy">
          <p className="tl-strategy-card__description">{description}</p>
        </div>
        <div className="tl-strategy-card__meta">
          <span className="tl-strategy-card__type">{typeLabel}</span>
          {unavailable && <span className="tl-strategy-card__unavailable">{unavailable}</span>}
        </div>
      </div>
      <div className="tl-strategy-card__actions">
        <Link to={detailHref} className="tl-strategy-card__more" aria-describedby={titleId}>View details <span aria-hidden="true">→</span></Link>
        {addHref
          ? <Link to={addHref} className="tl-btn tl-btn--primary" aria-describedby={titleId}>{isAi ? 'Add bot' : 'Add rule'}</Link>
          : <button type="button" className="tl-btn tl-btn--primary" disabled aria-describedby={titleId}>{isAi ? 'Add bot' : 'Add rule'}</button>}
      </div>
    </li>
  )
}

/** Signed-in strategies: starting points a person can add as a bot. Details live on each strategy's page. */
export default function StrategyWorkshop() {
  const location = useLocation()
  const searchParams = new URLSearchParams(location.search)
  const symbolContext = (searchParams.get('symbol') || searchParams.get('ticker') || '').trim().toUpperCase() || null
  const [state, setState] = useState({ loading: true })

  useEffect(() => {
    let live = true
    loadStrategyCatalog().then((data) => live && setState({ loading: false, data }))
    return () => { live = false }
  }, [])

  const d = state.data
  const symbolQuery = symbolContext ? `symbol=${encodeURIComponent(symbolContext)}` : ''
  const createBotHref = `/bots/new${symbolContext ? `?ticker=${encodeURIComponent(symbolContext)}` : ''}`

  return (
    <main className="tl-page tl-bots-page" aria-busy={state.loading} data-testid="strategy-workshop">
      <div className="tl-bots-page__header">
        <h1>Rules and bots</h1>
        <Link to={createBotHref} className="tl-btn tl-btn--primary">Add program</Link>
      </div>
      {state.loading ? (
        <div aria-hidden="true" data-testid="bots-loading">
          {[0, 1, 2, 3].map((i) => <span key={i} className="tl-skel" style={{ height: 72, marginTop: i ? 12 : 0 }} />)}
        </div>
      ) : (
        <section className="tl-bots-page__section" aria-labelledby="featured-title">
          <div className="tl-section-head">
            <h2 className="tl-section-title" id="featured-title">Available</h2>
          </div>
          {d.featuredError && <div className="tl-notice tl-notice--error" role="alert" style={{ marginBottom: 16 }}>{d.featuredError}</div>}
          {!d.featuredError && d.featured.length === 0 && <ContentState title="No starter strategies available" description="There are no published strategies to customize right now." />}
          <ul className="tl-strategy-grid">
            {d.featured.map((f) => {
              const p = strategyPresentation(f)
              return (
                <StrategyItem
                  key={f.id}
                  id={f.id}
                  testId="featured-bot"
                  title={strategyDisplayName({ templateId: f.id, name: f.name })}
                  description={p.description}
                  isAi={p.isAi}
                  typeLabel={p.isAi ? 'Bot' : 'Rule'}
                  detailHref={`/strategies/${encodeURIComponent(f.id)}${symbolQuery ? `?${symbolQuery}` : ''}`}
                  addHref={f.available ? `/bots/new?template=${encodeURIComponent(f.id)}${symbolContext ? `&ticker=${encodeURIComponent(symbolContext)}` : ''}` : null}
                  unavailable={f.available ? null : 'Not available to configure'}
                />
              )
            })}
            <StrategyItem
              id="personal-ai"
              testId="personal-ai-strategy"
              title="Personal AI Stock Trader"
              description="Researches stocks based on your preferred sectors, risk settings, and trade approval preferences."
              isAi
              typeLabel="Bot"
              detailHref={PERSONAL_AI_HREF}
              addHref={PERSONAL_AI_HREF}
            />
          </ul>
        </section>
      )}
    </main>
  )
}
