import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import EngineView from './EngineView'
import PricesView from './PricesView'
import ResearchHero from './ResearchHero'
import ResearchPerformance from './ResearchPerformance'
import { useConsoleSection } from './useConsoleSection'
import './console.css'

const TABS = [
  ['/alpha-engine', 'Research', true],
  ['/alpha-engine/results', 'Results', false],
  ['/alpha-engine/prices', 'Prices', false],
]

function ResearchRoute() {
  const state = useConsoleSection('brief', {})
  return (
    <EngineView state={state}>
      <ResearchHero publication={state.data?.publication} />
    </EngineView>
  )
}

function PerformanceRoute() {
  const state = useConsoleSection('brief', {})
  return (
    <EngineView state={state}>
      <ResearchPerformance data={state.data} />
    </EngineView>
  )
}

export default function AlphaEnginePage() {
  return (
    <main className="tl-page ae-page" data-testid="alpha-engine-console">
      <header className="ae-header">
        <h1 className="tl-title">Alpha Engine</h1>
        <nav className="ae-tabs" aria-label="Alpha Engine">
          {TABS.map(([to, label, end]) => (
            <NavLink key={to} to={to} end={end}>{label}</NavLink>
          ))}
        </nav>
      </header>
      <Routes>
        <Route index element={<ResearchRoute />} />
        <Route path="results" element={<PerformanceRoute />} />
        <Route path="performance" element={<Navigate to="/alpha-engine/results" replace />} />
        <Route path="prices" element={<PricesView />} />
        <Route path="records" element={<Navigate to="/alpha-engine" replace />} />
        <Route path="*" element={<Navigate to="/alpha-engine" replace />} />
      </Routes>
    </main>
  )
}
