import { Navigate, Route, Routes } from 'react-router-dom'
import ResearchBoard from './ResearchBoard'
import './console.css'

export default function AlphaEnginePage() {
  return (
    <main className="tl-page ae-page" data-testid="alpha-engine-console">
      <header className="ae-header">
        <h1 className="tl-title">Alpha Engine</h1>
      </header>
      <Routes>
        <Route index element={<ResearchBoard />} />
        <Route path="*" element={<Navigate to="/alpha-engine" replace />} />
      </Routes>
    </main>
  )
}
