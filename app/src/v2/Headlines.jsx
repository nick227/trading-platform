// A selected trade's latest headlines, in the right rail (MP4: News folded into the schedule). One read when the
// trade opens, no polling; the full feed stays one click away. Headlines are Alpaca's, unscored: shown as news,
// never as a signal.
import { usePolling } from './api.js'
import { ctTime, zoneLabel } from './format.js'

const when = (iso, session) => {
  const d = new Date(iso)
  const day = d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
  return day === session ? `${ctTime(iso)} ${zoneLabel()}` : d.toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric' })
}

export function StockHeadlines({ symbol, session, onAll = null, limit = 3 }) {
  const news = usePolling(symbol ? '/v2/news' : null, { symbol, hours: 48 }, 0)
  if (!symbol) return null
  const items = (news.data?.items ?? []).slice(0, limit)
  return (
    <section className="ts-headlines" aria-label={`${symbol} headlines`}>
      <h3 className="ts-section-title">Headlines</h3>
      {news.loading && !news.data ? <p className="muted small">Checking headlines…</p>
        : news.error && !news.data ? <p className="muted small">Headlines aren’t available right now.</p>
          : !items.length ? <p className="muted small">No {symbol} headlines in the last two days.</p>
            : (
              <ul>
                {items.map((n) => (
                  <li key={n.id}>
                    <span className="muted tiny">{when(n.publishedAt, session)}{n.source ? ` · ${n.source}` : ''}</span>
                    {n.url ? <a href={n.url} target="_blank" rel="noreferrer noopener">{n.headline}</a> : <span>{n.headline}</span>}
                  </li>
                ))}
              </ul>
            )}
      {onAll && <button type="button" className="btn ghost small" onClick={() => onAll(symbol)}>All {symbol} news</button>}
    </section>
  )
}
