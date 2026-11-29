import { DASH, plural, ratioPct } from '../../ui/format'
import { useConsoleSection } from './useConsoleSection'
import { plainName } from './display'
import { advantagePoints } from './researchBatch'

function count(value) {
  return Number.isFinite(Number(value)) ? Number(value).toLocaleString('en-US') : DASH
}

function pointsText(points) {
  if (points == null) return DASH
  const body = Math.abs(points).toFixed(1)
  if (Math.abs(points) < 0.05) return '0.0 points'
  return `${points > 0 ? '+' : '−'}${body} points`
}

function statusLine(publication) {
  if (!publication || publication.dataset_status === 'unavailable') return 'Research is unavailable'
  if (publication.dataset_status === 'empty') return 'No accepted research'
  if (publication.verdict === 'beat_baseline') return `${plainName(publication.strategy)} beat its baseline`
  if (publication.verdict === 'no_proven_edge' || publication.verdict === 'edge_not_out_of_sample') {
    return 'No strategy has demonstrated sufficient predictive reliability to qualify.'
  }
  return 'Edge not evaluated'
}

function ActivityFigure({ value, label, detail }) {
  return (
    <figure>
      <b className="tl-num">{value}</b>
      <figcaption>{label}{detail ? <span>{detail}</span> : null}</figcaption>
    </figure>
  )
}

function DiscoveryFigure({ asOf }) {
  const state = useConsoleSection('discovery', { as_of: asOf, limit: 1 })
  return <ActivityFigure value={count(state.data?.candidates?.total)} label="New discoveries" detail={asOf} />
}

export default function ResearchHero({ health, publication, publicationPending, asOf, predictionCount }) {
  const prices = health?.prices
  const methods = health?.strategy_stats
  const holdout = publication?.holdout
  const points = holdout ? advantagePoints(publication.confidence, holdout.baseline_rate) : null
  const unqualified = publication?.verdict === 'no_proven_edge' || publication?.verdict === 'edge_not_out_of_sample'
  const ahead = points != null && points > 0.05
  return (
    <section className="ae-panel ae-hero">
      <div className="ae-conclusion">
        <p className="ae-kicker">{plainName(publication?.strategy)}</p>
        {publicationPending ? null : <p className={unqualified ? 'ae-status-lead tl-verdict tl-verdict--noedge' : 'ae-status-lead'}>{statusLine(publication)}</p>}
        <p className={`ae-advantage ${ahead ? 'tl-pos' : points != null && points < -0.05 ? 'tl-neg' : ''}`}>{pointsText(points)}</p>
        <p className="ae-read">
          {publication ? `${ratioPct(publication.confidence)} hit rate against ${holdout ? ratioPct(holdout.baseline_rate) : DASH} always buying` : 'Holdout not stored'}
          {holdout?.signals != null ? `, from ${plural(holdout.signals, 'signal')}` : ''}. This result is {plainName(publication?.strategy)} only.
        </p>
      </div>
      <aside className="ae-activity">
        <p className="ae-kicker">Research activity</p>
        <p className="ae-read">What the engine processed. These counts are not accuracy.</p>
        <div className="ae-activity-grid">
          <ActivityFigure value={count(prices?.fresh)} label="Stocks with fresh prices" detail={prices?.expected != null ? `of ${count(prices.expected)}` : null} />
          <ActivityFigure value={count(predictionCount)} label="Latest forecasts" />
          {asOf ? <DiscoveryFigure asOf={asOf} /> : <ActivityFigure value={DASH} label="New discoveries" />}
          <ActivityFigure value={count(methods?.active)} label="Active methods" detail={methods?.total != null ? `${count(methods.total)} stored` : null} />
        </div>
      </aside>
    </section>
  )
}
