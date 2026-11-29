import EngineView from './EngineView'
import ResearchHero from './ResearchHero'
import { DiscoveryMethods, PredictionMethods, PublishedMethod } from './ResearchMethods'
import ResearchPerformance from './ResearchPerformance'
import { latestBatch } from './researchBatch'
import { useConsoleSection } from './useConsoleSection'

export default function ResearchBoard() {
  const brief = useConsoleSection('brief', {})
  const foundation = useConsoleSection('foundation', {})
  const discovery = useConsoleSection('discovery', { limit: 1 })
  const predictions = useConsoleSection('predictions', { limit: 100 })
  const following = useConsoleSection('predictions', { limit: 1, offset: 100 })
  const failure = [brief, foundation, discovery, predictions].find((state) => state.error)
  const waiting = !brief.data && !foundation.data && (brief.loading || foundation.loading)
  const batch = latestBatch(
    predictions.data?.records?.rows,
    following.data?.records?.rows?.[0],
    following.loading && !following.data,
  )
  if (waiting) return <p className="ae-note">Loading…</p>
  return (
    <>
      {failure ? <EngineView state={failure} /> : null}
      <ResearchHero
        health={foundation.data?.health}
        publication={brief.data?.publication}
        publicationPending={brief.loading && !brief.data}
        asOf={discovery.data?.candidates?.as_of ?? null}
        predictionCount={batch?.length}
      />
      <PredictionMethods rows={batch} />
      <DiscoveryMethods rows={discovery.data?.strategies?.rows} />
      <ResearchPerformance data={brief.data} />
      <PublishedMethod publication={brief.data?.publication} />
    </>
  )
}
