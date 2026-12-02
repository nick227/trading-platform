import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useSection } from './useSection'
import { loadAccuracy } from './data'
import './alphaEnginePublic.css'

export const isEngineAdmin = (user) => user?.role === 'admin' || user?.role === 'operator'

/** Signed in: My stocks first. Guests land on Stock lookup, which works without an account. */
export function tabsFor(user) {
  const common = [
    { to: '/alpha-engine/accuracy', label: 'Accuracy' },
    { to: '/alpha-engine/research', label: 'Research' },
    ...(isEngineAdmin(user) ? [{ to: '/alpha-engine/admin', label: 'Admin' }] : []),
  ]
  return user
    ? [{ to: '/alpha-engine', label: 'My stocks', end: true }, { to: '/alpha-engine/lookup', label: 'Stock lookup' }, ...common]
    : [{ to: '/alpha-engine', label: 'Stock lookup', end: true }, { to: '/alpha-engine/my-stocks', label: 'My stocks' }, ...common]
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
        <p className="tl-lede aep-intro__line">Every night after the US close, Alpha Engine sets each stock's 80% weekly range: where the price ends 8 weeks in 10.</p>
        <p className="tl-lede aep-intro__line aep-hide-sm">TradeLoom turns it into a stop price and a share count for your weekly loss limit.</p>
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
