import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useSection } from './useSection'
import { loadAccuracy } from './data'
import './alphaEnginePublic.css'

export const isEngineAdmin = (user) => user?.role === 'admin' || user?.role === 'operator'

export function tabsFor(user) {
  return [
    { to: '/alpha-engine', label: 'My stocks', end: true },
    { to: '/alpha-engine/lookup', label: 'Stock lookup' },
    { to: '/alpha-engine/accuracy', label: 'Accuracy' },
    { to: '/alpha-engine/research', label: 'Research' },
    ...(isEngineAdmin(user) ? [{ to: '/alpha-engine/admin', label: 'Admin' }] : []),
  ]
}

export default function AlphaEngineLayout() {
  const { user } = useAuth() ?? {}
  const acc = useSection(loadAccuracy, [])
  return (
    <main className="tl-page aep-page" data-testid="alpha-engine-page">
      <header className="aep-intro">
        <div className="aep-intro__top">
          <h1 className="tl-title">Alpha Engine</h1>
          {acc.data?.session ? <span className="aep-updated">Prices through {acc.data.session}</span> : null}
        </div>
        <p className="aep-intro__line">Runs every night after the US market closes. For each stock it measures the normal weekly price range.</p>
        <p className="aep-intro__line">TradeLoom turns that range into a stop price and a share count for your loss limit.</p>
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
