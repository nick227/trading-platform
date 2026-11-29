import ValueChart from '../../ui/ValueChart'
import { sessionDate } from '../../ui/format'
import { signedRatio } from './display'

function finite(value) {
  return Number.isFinite(Number(value))
}

export function resultPairs(predictions) {
  return (predictions?.scores?.rows ?? [])
    .filter((row) => finite(row.total_return_pred) && finite(row.total_return_actual))
    .filter((row) => Math.abs(row.total_return_pred) <= 1 && Math.abs(row.total_return_actual) <= 1)
    .slice(0, 12)
    .map((row) => ({ name: row.ticker, predicted: Number(row.total_return_pred), actual: Number(row.total_return_actual) }))
}

function Pair({ value, scale, kind }) {
  const width = `${(Math.abs(value) / scale) * 50}%`
  const place = value < 0 ? { right: '50%' } : { left: '50%' }
  return (
    <div className="ae-pair">
      <div className="ae-pair-track">
        <span className={`ae-pair-bar ae-pair-bar--${kind}${kind === 'actual' && value < 0 ? ' ae-pair-bar--neg' : ''}`} style={{ width, ...place }} />
      </div>
      <b>{signedRatio(value)}</b>
    </div>
  )
}

function PairChart({ pairs }) {
  const scale = Math.max(0.01, ...pairs.flatMap((row) => [Math.abs(row.predicted), Math.abs(row.actual)]))
  return (
    <div className="ae-result-chart">
      <div className="ae-chart-key"><span>Predicted</span><span>Actual</span></div>
      {pairs.map((row) => (
        <div key={row.name} className="ae-result-row">
          <span>{row.name}</span>
          <Pair value={row.predicted} scale={scale} kind="pred" />
          <Pair value={row.actual} scale={scale} kind="actual" />
        </div>
      ))}
    </div>
  )
}

export default function ResultChart({ predictions }) {
  const pairs = resultPairs(predictions)
  const dated = (predictions?.scores?.rows ?? []).map((row) => row.created_at).filter(Boolean).sort()
  if (pairs.length) {
    return (
      <>
        {dated.length ? <p className="ae-note">{sessionDate(dated[dated.length - 1], { year: true })}</p> : null}
        <PairChart pairs={pairs} />
      </>
    )
  }
  const predicted = predictions?.series?.predicted ?? []
  const actual = predictions?.series?.actual ?? []
  if (predicted.length && actual.length) {
    return (
      <ValueChart
        height={320}
        label="Predicted"
        secondaryLabel="Actual"
        points={predicted.map((point) => ({ t: point.timestamp, v: point.value }))}
        secondaryPoints={actual.map((point) => ({ t: point.timestamp, v: point.value }))}
      />
    )
  }
  return <p className="ae-read">No predicted and actual pair is stored.</p>
}
