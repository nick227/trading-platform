import { useState } from 'react'
import { Button } from '../../components/ui'
import { plural } from '../../ui/format'
import { FilterField } from './consoleParts'
import ForecastTable from './ForecastTable'
import { withRanges } from './forecastRows'
import { useConsoleSection } from './useConsoleSection'

const PAGE = 25

export default function PredictionsPage({ summary }) {
  const [offset, setOffset] = useState(0)
  const [symbol, setSymbol] = useState('')
  const [draft, setDraft] = useState('')
  const predictions = useConsoleSection('predictions', { limit: PAGE, offset, ticker: symbol })
  const forecasts = useConsoleSection('forecasts', { limit: 100, ticker: symbol })
  const records = predictions.data?.records
  const rows = withRanges(records?.rows, forecasts.data?.latest?.rows)
  const pending = summary.prediction_accuracy?.forward_pending
  const note = forecasts.data?.method?.not_forecast
  return (
    <section className="ae-panel">
      <p className="ae-read">{pending != null ? `${plural(pending, 'forecast')} still open. ` : ''}Direction and entry price come from the prediction record. An 80% range appears only when the price-range forecast stores one for that symbol and horizon.</p>
      {note ? <p className="ae-read">This range does not forecast a direction, a price target, or a confidence.</p> : null}
      <form className="ae-filters" onSubmit={(event) => { event.preventDefault(); setSymbol(draft.trim().toUpperCase()); setOffset(0) }}>
        <FilterField label="Symbol" value={draft} onChange={setDraft} placeholder="AAPL" />
        <Button type="submit" variant="secondary" size="sm">Apply</Button>
      </form>
      {predictions.loading && !predictions.data ? <p className="ae-note">Loading…</p> : null}
      {predictions.error ? <p className="ae-read">Predictions could not be loaded.</p> : null}
      {predictions.data ? <ForecastTable rows={rows} dataset={{ ...records, limit: records?.limit ?? PAGE, offset }} onPage={setOffset} /> : null}
    </section>
  )
}
