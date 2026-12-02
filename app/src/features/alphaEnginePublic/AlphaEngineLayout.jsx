import { NavLink, Outlet } from 'react-router-dom'
import { useSection } from './useSection'
import { loadRunLog } from './data'
import './alphaEnginePublic.css'

export const TABS = [
  { to: '/alpha-engine', label: 'Today', end: true },
  { to: '/alpha-engine/last-night', label: 'Last night' },
  { to: '/alpha-engine/track-record', label: 'Track record' },
  { to: '/alpha-engine/inventory', label: 'Inventory' },
]

const stamp = (iso) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })

export default function AlphaEngineLayout() {
  const run = useSection(loadRunLog, [])
  return (
    <main className="tl-page aep-page" data-testid="alpha-engine-page">
      <header className="aep-intro">
        <div className="aep-intro__top">
          <h1 className="tl-title">Alpha Engine</h1>
          {run.data?.finishedAt ? <span className="aep-updated">Updated {stamp(run.data.finishedAt)} UTC</span> : null}
        </div>
        <p className="aep-intro__line">Our risk engine. Every night it measures how much each stock and portfolio normally moves.</p>
        <ol className="aep-steps" aria-label="What it gives you">
          <li><span className="aep-steps__n">1</span>How much to buy</li>
          <li><span className="aep-steps__n">2</span>Where to put a stop</li>
          <li><span className="aep-steps__n">3</span>When to wait</li>
        </ol>
      </header>
      <nav className="aep-tabs" aria-label="Alpha Engine">
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end} className="aep-tabs__link">{t.label}</NavLink>
        ))}
      </nav>
      <div className="aep-body">
        <Outlet />
      </div>
    </main>
  )
}
