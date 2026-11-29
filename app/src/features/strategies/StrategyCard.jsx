import { Link } from 'react-router-dom'
import { strategyDisplayName } from '../../ui/strategyPresentation'
import {
  catalogOverview,
  catalogPeriod,
  deriveCardEvidenceMetrics,
  strategyCategoryMeta,
} from './strategyCatalogCopy'
import StrategyResultSummary from './StrategyResultSummary'
import StrategyThumbnail from './StrategyThumbnail'
import PlatformBotSummary from '../platformBots/PlatformBotSummary'
import './strategy-catalog.css'
import { RECORDED_LABEL } from '../platformBots/platformBotsApi'

export function mainEvidenceWindow(strategy) {
  const windows = strategy?.windows || {}
  const isAi = strategy?.tags?.includes('ai') || strategy?.templateId === 'tmpl_ai_catalyst_momentum' || strategy?.templateId === 'tmpl_alpha_research'
  if (isAi) return 'forward'
  if (windows['5Y']?.status === 'ok') return '5Y'
  if (windows['1Y']?.status === 'ok') return '1Y'
  if (windows['5Y']) return '5Y'
  if (windows['1Y']) return '1Y'
  if (windows.holdout) return 'holdout'
  return '5Y'
}

/** Semantic card content is static; only its explicit footer action navigates. */
/**
 * Shared by the public catalog and the signed-in strategy list. `actions` adds footer actions
 * (e.g. Customize) beside "View strategy"; `children` adds sections below the results.
 */
export default function StrategyCard({ strategy, symbolContext = null, recorded = undefined, actions = null, children = null }) {
  const window = mainEvidenceWindow(strategy)
  const summary = strategy.windows?.[window]
  const category = strategyCategoryMeta(strategy)
  const metrics = deriveCardEvidenceMetrics(summary, window)
  const detailHref = symbolContext
    ? `/strategies/${encodeURIComponent(strategy.templateId)}?symbol=${encodeURIComponent(symbolContext)}`
    : `/strategies/${encodeURIComponent(strategy.templateId)}`
  return (
    <article className="tl-strategy-catalog-card" data-testid="strategy-card">
      <StrategyThumbnail templateId={strategy.templateId} />
      <div className="tl-strategy-catalog-card__body">
        <header className="tl-strategy-catalog-card__identity">
          <div className="tl-strategy-catalog-card__topline">
            <span className="tl-strategy-catalog-card__family" data-testid="strategy-family-tag">{category.family}</span>
            <span className="tl-strategy-catalog-card__mode">{category.mode}</span>
          </div>
          <h2>{strategyDisplayName(strategy)}</h2>
          <p className="tl-strategy-catalog-card__description">{catalogOverview(strategy)}</p>
        </header>
        <section className="tl-strategy-catalog-card__evidence" aria-label="Published test results">
          <div className="tl-strategy-catalog-card__evidence-head">
            <h3 className="tl-strategy-catalog-card__period">{catalogPeriod(window)}</h3>
            <span
              className={`tl-strategy-sample-pill tl-strategy-sample-pill--${metrics.sampleSize.tier}`}
              data-testid="strategy-sample-tier"
            >
              {metrics.sampleSize.label}
            </span>
          </div>
          <StrategyResultSummary summary={summary} window={window} metrics={metrics} />
        </section>
        {recorded !== undefined && (
          <section className="tl-strategy-catalog-card__evidence" aria-label={RECORDED_LABEL} data-testid="strategy-card-recorded">
            <div className="tl-strategy-catalog-card__evidence-head">
              <h3 className="tl-strategy-catalog-card__period">{RECORDED_LABEL} · TradeLoom bot</h3>
            </div>
            <PlatformBotSummary bot={recorded} compact />
          </section>
        )}
        {children}
        <footer className="tl-strategy-catalog-card__footer">
          {actions}
          <Link className="tl-strategy-catalog-card__action" to={detailHref}>
            View strategy <span aria-hidden="true">→</span>
          </Link>
        </footer>
      </div>
    </article>
  )
}

/**
 * The Personal AI Stock Trader as an ordinary catalog entry. It is configured per person, so it has
 * no standardized published test; its page explains how it works and lets signed-in users set it up.
 */
export function AiTraderCatalogCard() {
  return (
    <article className="tl-strategy-catalog-card" data-testid="strategy-card-ai-trader">
      <StrategyThumbnail templateId="tmpl_ai_catalyst_momentum" />
      <div className="tl-strategy-catalog-card__body">
        <header className="tl-strategy-catalog-card__identity">
          <div className="tl-strategy-catalog-card__topline">
            <span className="tl-strategy-catalog-card__family" data-testid="strategy-family-tag">Autonomous AI</span>
            <span className="tl-strategy-catalog-card__mode">Personalized</span>
          </div>
          <h2>Personal AI Stock Trader</h2>
          <p className="tl-strategy-catalog-card__description">Researches stocks based on your preferred sectors, risk settings, and trade approval preferences.</p>
        </header>
        <section className="tl-strategy-catalog-card__evidence" aria-label="Published test results">
          <div className="tl-strategy-catalog-card__evidence-head">
            <h3 className="tl-strategy-catalog-card__period">Results</h3>
          </div>
          <p className="tl-small tl-muted m0">No standardized test is published, because each trader follows its owner’s own settings.</p>
        </section>
        <footer className="tl-strategy-catalog-card__footer">
          <Link className="tl-strategy-catalog-card__action" to="/ai-stock-trader#personal-ai-trader">
            View strategy <span aria-hidden="true">→</span>
          </Link>
        </footer>
      </div>
    </article>
  )
}
