import { Navigate, Route, Routes } from 'react-router-dom'
import EngineView from './EngineView'
import ResearchHero from './ResearchHero'
import ResearchPerformance from './ResearchPerformance'
import { useConsoleSection } from './useConsoleSection'
import './console.css'

function ResearchPage() {
  const state = useConsoleSection('brief', {})
  return (
    <EngineView state={state}>
      <ResearchHero publication={state.data?.publication} />
      <ResearchPerformance data={state.data} />
    </EngineView>
  )
}

export default function AlphaEnginePage() {
  return (
    <main className="tl-page ae-page" data-testid="alpha-engine-console">
      <header className="ae-header">
        <h1 className="tl-title">Alpha Engine</h1>
        <p className="ae-purpose">The current call, and how often that kind of call has been right.</p>
      </header>
      <Routes>
        <Route index element={<ResearchPage />} />
        <Route path="*" element={<Navigate to="/alpha-engine" replace />} />
      </Routes>
    </main>
  )
}
