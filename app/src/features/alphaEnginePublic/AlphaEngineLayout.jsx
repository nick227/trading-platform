import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useSection } from './useSection'
import { loadAccuracy } from './data'
import { shortDate } from './parts'
import '../../styles/research.css'
import './alphaEnginePublic.css'

export const isEngineAdmin = (user) => user?.role === 'admin' || user?.role === 'operator'

/** Consolidated 5-destination navigation; admins also see Jobs and Findings first. */
export function tabsFor(user) {
  const admin = isEngineAdmin(user)
  return [
    ...(admin
      ? [
          { to: '/alpha-engine', label: 'Jobs', end: true },
          { to: '/alpha-engine/findings', label: 'Findings' },
          { to: '/alpha-engine/overview', label: 'Research' },
        ]
      : [{ to: '/alpha-engine', label: 'Research', end: true }]),
    { to: '/alpha-engine/library', label: 'Library' },
    { to: '/alpha-engine/fundamentals', label: 'Companies' },
    { to: '/alpha-engine/markets', label: 'Markets' },
    { to: '/alpha-engine/accuracy', label: 'Statistical validation' },
  ]
}

export default function AlphaEngineLayout() {
  const { user } = useAuth() ?? {}
  const acc = useSection(loadAccuracy, [])
  return (
    <main className="tl-page rk-page aep-page" data-testid="alpha-engine-page">
      <header className="aep-intro">
        <div className="aep-intro__top">
          <h1 className="rk-display-l">Alpha Engine</h1>
          {acc.data?.session ? <span className="aep-updated rk-num">Prices up to {shortDate(acc.data.session)}</span> : null}
        </div>
        <p className="rk-dek aep-intro__line">
          Tested market research, company fundamentals, and statistical validation.
        </p>
      </header>
      <nav className="aep-tabs" aria-label="Alpha Engine">
        {tabsFor(user).map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end} className="aep-tabs__link">{t.label}</NavLink>
        ))}
      </nav>
      <div className="aep-body">
        <Outlet />
      </div>
    </main>
  )
}
