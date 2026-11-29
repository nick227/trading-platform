import EngineView from './EngineView'
import ResearchHero from './ResearchHero'
import { StockForecasts } from './ResearchMethods'
import { HistoricalResearch, ResearchGaps } from './ResearchPerformance'
import { useConsoleSection } from './useConsoleSection'

export default function ResearchBoard() {
  const summary = useConsoleSection('summary', {})
  const predictions = useConsoleSection('predictions', { limit: 100 })
  const brief = useConsoleSection('brief', {})
  if (summary.loading && !summary.data) return <p className="ae-note">Loading…</p>
  if (summary.error) return <EngineView state={summary} />
  return (
    <>
      <StockForecasts
        records={predictions.data?.records?.rows}
        publication={brief.data?.publication}
        summary={summary.data}
        pending={summary.data?.prediction_accuracy?.forward_pending}
      />
      <ResearchHero summary={summary.data} />
      <HistoricalResearch summary={summary.data} />
      <ResearchGaps summary={summary.data} />
    </>
  )
}