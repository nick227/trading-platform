import { DASH, plural, ratioPct } from '../../ui/format'
import { useConsoleSection } from './useConsoleSection'
import { plainName } from './display'

function count(value) {
  return Number.isFinite(Number(value)) ? Number(value).toLocaleString('en-US') : DASH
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

function Figure({ value, label, detail }) {
  return (
    <figure>
      <b className="tl-num">{value}</b>
      <figcaption>
        {label}
        {detail ? <span className="ae-note">{detail}</span> : null}
      </figcaption>
    </figure>
  )
}

function DiscoveryFigure({ asOf }) {
  const state = useConsoleSection('discovery', { as_of: asOf, limit: 1 })
  return <Figure value={count(state.data?.candidates?.total)} label="New discoveries" detail={asOf} />
}

export default function ResearchHero({ health, publication, publicationPending, asOf, predictionCount }) {
  const prices = health?.prices
  const methods = health?.strategy_stats
  const holdout = publication?.holdout
  const method = plainName(publication?.strategy)
  const unqualified = publication?.verdict === 'no_proven_edge' || publication?.verdict === 'edge_not_out_of_sample'
  return (
    <div className="ae-hero">
      {publicationPending ? null : <p className={unqualified ? 'ae-status-lead tl-verdict tl-verdict--noedge' : 'ae-status-lead'}>{statusLine(publication)}</p>}
      <div className="ae-figures">
        <Figure value={count(prices?.fresh)} label="Stocks with fresh prices" detail={prices?.expected != null ? `of ${count(prices.expected)}` : null} />
        <Figure value={count(predictionCount)} label="Latest predictions" />
        {asOf ? <DiscoveryFigure asOf={asOf} /> : <Figure value={DASH} label="New discoveries" />}
        <Figure value={count(methods?.active)} label="Active methods" detail={methods?.total != null ? `${count(methods.total)} stored` : null} />
        <Figure value={publication ? ratioPct(publication.confidence) : DASH} label="Trend momentum accuracy" detail={method === DASH ? null : method} />
        <Figure value={holdout ? ratioPct(holdout.baseline_rate) : DASH} label="Baseline, same holdout" detail={holdout?.signals != null ? plural(holdout.signals, 'signal') : null} />
      </div>
    </div>
  )
}
