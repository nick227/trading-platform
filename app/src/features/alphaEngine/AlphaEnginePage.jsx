import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useConsoleSection } from './useConsoleSection'
import FoundationSection from './FoundationSection'
import MarketSection from './MarketSection'
import DiscoverySection from './DiscoverySection'
import EventsSection from './EventsSection'
import PredictionsSection from './PredictionsSection'
import StrategiesSection from './StrategiesSection'
import ConsensusSection from './ConsensusSection'
import MlSection from './MlSection'
import ResearchHero from './ResearchHero'
import ResearchPerformance from './ResearchPerformance'
import './console.css'

const LINKS = [
  ['research', 'Research'],
  ['performance', 'Performance'],
  ['market', 'Market'],
  ['discovery', 'Discovery'],
  ['predictions', 'Predictions'],
  ['strategies', 'Strategies'],
  ['consensus', 'Consensus'],
  ['events', 'Events'],
  ['ml', 'Models'],
  ['system', 'System'],
]

const INITIAL = {
  market: { limit: 25, offset: 0, timeframe: '1d', ticker: '' },
  discovery: { limit: 25, offset: 0, offset_outcomes: 0, strategy: '', symbol: '', as_of: '' },
  events: { limit: 25, offset: 0, offset_scored: 0, offset_mra: 0, ticker: '' },
  predictions: { limit: 25, offset: 0, offset_runs: 0, offset_scores: 0, ticker: '', run_id: '' },
  strategies: { limit: 25, offset: 0, offset_performance: 0, offset_evolution: 0, track: '', status: '' },
  consensus: { limit: 25, offset: 0, offset_rankings: 0, offset_recommendations: 0, ticker: '' },
  ml: { limit: 25, offset: 0, horizon: '' },
}

export default function AlphaEnginePage() {
  const location = useLocation()
  const [queries, setQueries] = useState(INITIAL)
  const brief = useConsoleSection('brief', {})
  const foundation = useConsoleSection('foundation', {})
  const market = useConsoleSection('market', queries.market)
  const discovery = useConsoleSection('discovery', queries.discovery)
  const events = useConsoleSection('events', queries.events)
  const predictions = useConsoleSection('predictions', queries.predictions)
  const strategies = useConsoleSection('strategies', queries.strategies)
  const consensus = useConsoleSection('consensus', queries.consensus)
  const ml = useConsoleSection('ml', queries.ml)
  const set = (key) => (next) => setQueries((current) => ({ ...current, [key]: next }))

  useEffect(() => {
    const id = location.hash.replace('#', '')
    if (id) document.getElementById(id)?.scrollIntoView()
  }, [location.hash])

  return (
    <main className="tl-page ae-page" data-testid="alpha-engine-console">
      <header className="ae-header">
        <h1 className="tl-title">Alpha Engine</h1>
        <nav className="ae-contents" aria-label="Alpha Engine sections">
          {LINKS.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
          <Link to="/tasks">Tasks</Link>
        </nav>
      </header>
      <ResearchHero state={brief} />
      <ResearchPerformance state={brief} />
      <MarketSection state={market} query={queries.market} setQuery={set('market')} />
      <DiscoverySection state={discovery} query={queries.discovery} setQuery={set('discovery')} />
      <PredictionsSection state={predictions} query={queries.predictions} setQuery={set('predictions')} />
      <StrategiesSection state={strategies} query={queries.strategies} setQuery={set('strategies')} />
      <ConsensusSection state={consensus} query={queries.consensus} setQuery={set('consensus')} />
      <EventsSection state={events} query={queries.events} setQuery={set('events')} />
      <MlSection state={ml} query={queries.ml} setQuery={set('ml')} />
      <FoundationSection state={foundation} />
    </main>
  )
}
