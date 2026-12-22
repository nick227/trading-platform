// News (L0): a quiet reader for the active ticker's last 48 hours of Alpaca headlines, out of the chart's way.
// Each headline can jump to Live for that ticker. L3 adds every ticker at once, earnings dates and the macro backdrop.
import { usePolling } from './api.js'

const ctWhen = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'short', hour: 'numeric', minute: '2-digit' })

export function NewsView({ ticker, symbols, onTicker, onOpenLive }) {
  const news = usePolling(ticker ? '/v2/news' : null, { symbol: ticker }, 5 * 60_000)
  const items = news.data?.items ?? []
  return (
    <section className="panel news" aria-label="News">
      <div className="ticker-tabs" role="tablist" aria-label="Ticker">
        {symbols.map((s) => (
          <button key={s} type="button" role="tab" aria-selected={s === ticker} className={s === ticker ? 'on' : ''} onClick={() => onTicker(s)}><span className="sym">{s}</span></button>
        ))}
      </div>
      <div className="panel-head stacked">
        <h2>{ticker ? `${ticker} headlines · last 48 hours` : 'Headlines'}</h2>
        <span className="muted small">From Alpaca’s news feed. Listed, not judged — TradeLoom doesn’t read headlines for you.</span>
      </div>
      <div className="news-body">
        {!ticker ? <p className="muted">Pick a ticker.</p>
          : news.loading && !news.data ? <p className="muted">Checking headlines…</p>
            : news.error && !news.data ? <p className="muted">Couldn’t check headlines just now.</p>
              : items.length === 0 ? <p className="muted">No {ticker} headlines in the last 48 hours.</p>
                : (
                  <ul className="news-reader">{items.map((n) => (
                    <li key={n.id}>
                      <span className="muted tiny">{ctWhen(n.publishedAt)} CT{n.source ? ` · ${n.source}` : ''}</span>
                      {n.url ? <a href={n.url} target="_blank" rel="noreferrer noopener">{n.headline}</a> : <span>{n.headline}</span>}
                      {n.summary && <p className="muted small">{n.summary}</p>}
                      <button type="button" className="btn ghost small" onClick={() => onOpenLive(ticker)}>Open {ticker} in Live</button>
                    </li>
                  ))}</ul>
                )}
      </div>
    </section>
  )
}
