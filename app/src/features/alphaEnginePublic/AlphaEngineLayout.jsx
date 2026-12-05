import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useSection } from './useSection'
import { loadAccuracy } from './data'
import { shortDate } from './parts'
import './alphaEnginePublic.css'

export const isEngineAdmin = (user) => user?.role === 'admin' || user?.role === 'operator'

/** Admins and operators land on Jobs first; everyone else lands on Overview. */
export function tabsFor(user) {
  const admin = isEngineAdmin(user)
  return [
    ...(admin
      ? [
          { to: '/alpha-engine', label: 'Jobs', end: true },
          { to: '/alpha-engine/findings', label: 'Findings' },
          { to: '/alpha-engine/overview', label: 'Overview' },
        ]
      : [{ to: '/alpha-engine', label: 'Overview', end: true }]),
    { to: '/alpha-engine/library', label: 'Library' },
    { to: '/alpha-engine/experiments', label: 'Experiments' },
    { to: '/alpha-engine/graph', label: 'Graph' },
    { to: '/alpha-engine/analogs', label: 'Analogs' },
    { to: '/alpha-engine/horizons', label: 'Horizons' },
    { to: '/alpha-engine/fundamentals', label: 'Fundamentals' },
    { to: '/alpha-engine/macro', label: 'Macro' },
    { to: '/alpha-engine/evaluation', label: 'Evaluation' },
    { to: '/alpha-engine/evidence', label: 'Evidence' },
    { to: '/alpha-engine/potions', label: 'Potions' },
    { to: '/alpha-engine/accuracy', label: 'Accuracy' },
  ]
}

export default function AlphaEngineLayout() {
  const { user } = useAuth() ?? {}
  const acc = useSection(loadAccuracy, [])
  return (
    <main className="tl-page aep-page" data-testid="alpha-engine-page">
      <header className="aep-intro">
        <div className="aep-intro__top">
          <h1 className="tl-title">Alpha Engine Scientific Laboratory</h1>
          {acc.data?.session ? <span className="aep-updated">Prices up to {shortDate(acc.data.session)}</span> : null}
        </div>
        <p className="tl-lede aep-intro__line">
          Quantitative research platform: pre-holdout statistical discoveries, historical base rates, point-in-time filings,
          and independent range calibration.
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
