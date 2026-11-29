import { plural, ratioPct, tone } from '../../ui/format'
import { plainName } from './display'
import { edgeText, evidenceLabel, horizonText, measuredResults, validationLabel } from './summaryText'

export default function ResearchHero({ summary }) {
  const results = measuredResults(summary).slice(0, 4)
  return (
    <section className="ae-panel">
      <div className="ae-block-head">
        <h2>Measured results</h2>
      </div>
      <p className="ae-read">The strongest stored measurements for the forecasts above. A result is shown with its evidence and validation status whether or not it has passed.</p>
      {results.length === 0 ? <p className="ae-read">No measured result is stored.</p> : (
        <div className="ae-results-grid">
          {results.map((result) => (
            <article key={result.key}>
              <p className="ae-kicker">{evidenceLabel(result.evidence)}</p>
              <p className={`ae-result-rate ${tone(result.edge)}`}>{ratioPct(result.accuracy)}</p>
              <p className="ae-read">{plainName(result.name)}{result.horizon ? ` · ${horizonText(result.horizon)}` : ''}</p>
              <p className="ae-read">Baseline {ratioPct(result.baseline)}. {result.edge != null ? `${edgeText(result.edge)} versus baseline. ` : ''}{validationLabel(result.validation)}.{result.n != null ? ` ${plural(result.n, 'outcome')}.` : ''}</p>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}