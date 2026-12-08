import { NavLink, Outlet } from 'react-router-dom'
import { useSection } from './useSection'
import { loadLatestSessionDate } from './data'
import { shortDate } from './parts'
import '../../styles/research.css'
import './alphaEnginePublic.css'

export const isEngineAdmin = (user) => user?.role === 'admin' || user?.role === 'operator'

/**
 * The same five destinations for everyone (P8). Engine operations (sessions, jobs, forward picks) live in
 * Admin → Alpha Engine, not here.
 */
export const ALPHA_ENGINE_TABS = [
  { to: '/alpha-engine', label: 'Overview', end: true },
  { to: '/alpha-engine/library', label: 'Research' },
  { to: '/alpha-engine/accuracy', label: 'Validation' },
  { to: '/alpha-engine/fundamentals', label: 'Companies' },
  { to: '/alpha-engine/markets', label: 'Markets' },
]

export default function AlphaEngineLayout() {
  const latest = useSection(loadLatestSessionDate, [])
  return (
    <main className="tl-page rk-page aep-page" data-testid="alpha-engine-page">
      <header className="aep-intro">
        <div className="aep-intro__top">
          <h1 className="rk-display-l">Alpha Engine</h1>
          {latest.data?.latest_session ? <span className="aep-updated rk-num">Prices up to {shortDate(latest.data.latest_session)}</span> : null}
        </div>
        <p className="rk-dek aep-intro__line">
          Tested market research, company fundamentals, and statistical validation.
        </p>
      </header>
      <nav className="aep-tabs" aria-label="Alpha Engine">
        {ALPHA_ENGINE_TABS.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end} className="aep-tabs__link">{t.label}</NavLink>
        ))}
      </nav>
      <div className="aep-body">
        <Outlet />
      </div>
    </main>
  )
}
