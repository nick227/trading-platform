import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import EngineView from './EngineView'
import Dashboard from './Dashboard'
import PredictionsPage from './PredictionsPage'
import PerformancePage from './PerformancePage'
import ResearchPage from './ResearchPage'
import DataPage from './DataPage'
import { useConsoleSection } from './useConsoleSection'
import './console.css'

// Admin-only engine console (moved from /alpha-engine; the public page lives there now).
const LINKS = [
  { to: '/admin/alpha-engine', label: 'Overview', end: true },
  { to: '/admin/alpha-engine/predictions', label: 'Predictions' },
  { to: '/admin/alpha-engine/performance', label: 'Performance' },
  { to: '/admin/alpha-engine/research', label: 'Research' },
  { to: '/admin/alpha-engine/data', label: 'Data' },
]

export default function AlphaEnginePage() {
  const summary = useConsoleSection('summary', {})
  return (
    <main className="tl-page ae-page" data-testid="alpha-engine-console">
      <header className="ae-header">
        <h1 className="tl-title">Alpha Engine</h1>
        <nav className="ae-nav" aria-label="Alpha Engine">
          {LINKS.map((link) => <NavLink key={link.to} to={link.to} end={link.end}>{link.label}</NavLink>)}
        </nav>
      </header>
      {summary.loading && !summary.data ? <p className="ae-note">Loading…</p> : null}
      {summary.error ? <EngineView state={summary} /> : null}
      {summary.data ? (
        <Routes>
          <Route index element={<Dashboard summary={summary.data} />} />
          <Route path="predictions" element={<PredictionsPage summary={summary.data} />} />
          <Route path="performance" element={<PerformancePage summary={summary.data} />} />
          <Route path="research" element={<ResearchPage summary={summary.data} />} />
          <Route path="data" element={<DataPage summary={summary.data} />} />
          <Route path="results" element={<Navigate to="/admin/alpha-engine/predictions" replace />} />
          <Route path="records" element={<Navigate to="/admin/alpha-engine/predictions" replace />} />
          <Route path="*" element={<Navigate to="/admin/alpha-engine" replace />} />
        </Routes>
      ) : null}
    </main>
  )
}
