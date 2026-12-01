import { Link } from 'react-router-dom'
import { moneyWhole } from '../../ui/format'

const KIND = { buy: 'Buy List', sell: 'Sell List', trade: 'Trade List' }

function mondayWeek(today) {
  const [year, month, day] = String(today).slice(0, 10).split('-').map(Number)
  if (!year) return []
  const date = new Date(Date.UTC(year, month - 1, day))
  const offset = (date.getUTCDay() + 6) % 7
  return Array.from({ length: 7 }, (_, index) => {
    const next = new Date(date)
    next.setUTCDate(date.getUTCDate() - offset + index)
    return next.toISOString().slice(0, 10)
  })
}

export function PortfolioSchedule({ calendar }) {
  const today = calendar?.today
  const days = new Map((calendar?.days ?? []).map(day => [day.date, day]))
  const week = mondayWeek(today)
  return (
    <section className="tl-section" id="schedule" aria-labelledby="portfolio-schedule-title">
      <div className="tl-section-head">
        <h2 className="tl-section-title" id="portfolio-schedule-title">Schedule</h2>
      </div>
      <ol className="tl-portfolio-week">
        {week.map(date => {
          const day = days.get(date)
          const count = (day?.items?.length ?? 0) + (day?.scheduled?.length ?? 0)
          const stamp = new Date(`${date}T12:00:00Z`)
          return (
            <li key={date} className={date === today ? 'is-today' : ''}>
              <span>{stamp.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })}</span>
              <strong>{stamp.getUTCDate()}</strong>
              {count > 0 && <span className="tl-portfolio-week__count">{count}</span>}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

export function PortfolioSyncs({ syncs }) {
  return (
    <section className="tl-section" id="synced" aria-labelledby="portfolio-synced-title" data-testid="portfolio-synced">
      <div className="tl-section-head">
        <h2 className="tl-section-title" id="portfolio-synced-title">Synced</h2>
        <Link to="/profiles">Manage</Link>
      </div>
      {syncs.length === 0 ? <p className="tl-muted">No synced personalities.</p> : (
        <ul className="tl-list">
          {syncs.map(sync => (
            <li key={sync.handle}>
              <Link to={`/u/${encodeURIComponent(sync.handle)}`}>{sync.displayName}</Link>
              <span className="tl-small tl-muted"> Paper simulation{sync.symbol ? ` · ${sync.symbol}` : ''}{sync.paperBudget != null ? ` · ${moneyWhole(sync.paperBudget)} risk budget` : ''}</span>
              {sync.headline && <span className="tl-small tl-muted"> {sync.headline}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function PortfolioLists({ lists }) {
  return (
    <section className="tl-section" id="lists" aria-labelledby="portfolio-lists-title" data-testid="portfolio-lists">
      <div className="tl-section-head">
        <h2 className="tl-section-title" id="portfolio-lists-title">My Lists</h2>
        <Link to="/buy-lists/new" state={{ from: { href: '/portfolio#lists', label: 'Portfolio' } }} className="tl-btn tl-btn--primary tl-btn--sm">New list</Link>
      </div>
      {lists.length === 0 ? <p className="tl-muted">No lists yet.</p> : (
        <ul className="tl-list">
          {lists.map(list => (
            <li key={list.id}>
              <Link to={`/buy-lists/${list.id}`}>{list.name}</Link>
              <span className="tl-small tl-muted"> {KIND[list.listKind] || 'Buy List'} · {list.status === 'published' ? 'Published' : 'Draft'} · {moneyWhole(list.total)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
