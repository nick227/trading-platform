// News (L3): a calm reader for the last 24–48 hours of Alpaca headlines across the desk's tickers (or just the
// active one), with upcoming earnings dates and a measured market backdrop beside it. Headlines are listed, not
// judged. Each one can jump to Live for its ticker; a headline touching a scheduled ticker gets a quiet
// "Triage with AI" chip that sends it to the docked rail (never expands it).
import { useEffect, useState } from 'react'
import { usePolling } from './api.js'
import { price, ctTime, formatWhen, zoneLabel, minutesLabel } from './format.js'
import { Gloss } from './Gloss.jsx'
import { EARNINGS_AHEAD_DAYS, earningsList, scheduledByTicker } from './news.js'

const ctWhen = (iso) => formatWhen(iso)
const dayLabel = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' })
const pct = (a, b) => (a != null && b ? (a / b - 1) * 100 : null)
const signedPct = (v) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`)
const STATE_LABEL = { in_trade: 'In trade', watching: 'Watching', planned: 'Scheduled' }
function Backdrop({ day, backdrop }) {
  const rows = backdrop.data?.symbols ?? []
  const feed = new Map((day?.feed?.symbols ?? []).map((s) => [s.symbol, s]))
  const today = day?.session === day?.today
  return (
    <section className="news-side" aria-label="Market backdrop">
      <h3>Market backdrop</h3>
      {backdrop.loading && !backdrop.data ? <p className="muted small">Loading…</p>
        : backdrop.error && !backdrop.data ? (
          <div className="retry-row">
            <p className="muted small">Daily history isn’t available right now.</p>
            <button type="button" className="btn ghost small" onClick={() => backdrop.reload()}>Retry</button>
          </div>
        )
        : !rows.some((r) => r.previousClose != null) ? <p className="muted small">Daily history isn’t available right now.</p>
          : (
            <table className="backdrop">
              <thead><tr><th /><th>Last</th><th>vs prior close</th><th>5 days <Gloss term="fiveDayMove" /></th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const last = today ? feed.get(r.symbol)?.lastPrice ?? null : null
                  const d1 = pct(last, r.previousClose)
                  const d5 = pct(r.previousClose, r.fiveDayAgoClose)
                  return (
                    <tr key={r.symbol}>
                      <th scope="row">{r.symbol}</th>
                      <td>{last != null ? price(last) : <span className="muted">{price(r.previousClose)}</span>}</td>
                      <td className={d1 > 0 ? 'up' : d1 < 0 ? 'down' : ''}>{signedPct(d1)}</td>
                      <td className={d5 > 0 ? 'up' : d5 < 0 ? 'down' : ''}>{signedPct(d5)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
      <p className="muted tiny">
        {rows[0]?.previousSession ? `Prior close ${dayLabel(rows[0].previousSession)}; 5 days from ${dayLabel(rows[0].fiveDayFrom)}. ` : ''}
        Last price is IEX during the session.
      </p>
    </section>
  )
}

const ctClock = (iso) => ctTime(iso)

function Releases({ backdrop }) {
  const macro = backdrop.data?.macro
  return (
    <section className="news-side" aria-label="Scheduled releases">
      <h3>Scheduled releases</h3>
      {backdrop.loading && !backdrop.data ? <p className="muted small">Loading…</p>
        : backdrop.error && !backdrop.data ? (
          <div className="retry-row">
            <p className="muted small">Couldn’t load the releases calendar.</p>
            <button type="button" className="btn ghost small" onClick={() => backdrop.reload()}>Retry</button>
          </div>
        )
        : !macro?.items?.length ? <p className="muted small">Nothing scheduled in the next 45 days{macro ? '' : ' (couldn’t load the calendar)'}.</p>
          : (
            <ul className="earnings-list releases">
              {macro.items.map((m) => (
                <li key={m.id}>
                  <span className="sym">{dayLabel(m.date).replace(/^\w+, /, '')}</span>
                  <span>{m.label}{m.at ? ` · ${ctClock(m.at)} ${zoneLabel()}` : ''}</span>
                </li>
              ))}
            </ul>
          )}
      <p className="muted tiny">From the BLS and Federal Reserve calendars{macro?.coveredUntil ? `, published through ${macro.coveredUntil.slice(0, 4)}` : ''}. Fed times are the usual ${minutesLabel(780)} ${zoneLabel()} statement. Options expiration is the third Friday.</p>
    </section>
  )
}

function Earnings({ day, scheduled }) {
  const list = earningsList(day)
  return (
    <section className="news-side" aria-label="Upcoming earnings">
      <h3>Earnings · next {EARNINGS_AHEAD_DAYS} days</h3>
      {list == null ? <p className="muted small">Couldn’t check earnings dates just now.</p>
        : list.length === 0 ? <p className="muted small">None of the desk’s tickers report in the next {EARNINGS_AHEAD_DAYS} days.</p>
          : (
            <ul className="earnings-list">
              {list.map((i) => (
                <li key={`${i.symbol}${i.date}`} className={scheduled.has(i.symbol) ? 'scheduled' : ''}>
                  <span className="sym">{i.symbol}</span>
                  <span>{i.days === 0 ? 'Today' : i.days < 0 ? `Reported ${dayLabel(i.date)}` : `${dayLabel(i.date)} · ${i.days} day${i.days === 1 ? '' : 's'}`}</span>
                  {scheduled.has(i.symbol) && <span className="muted tiny">{STATE_LABEL[scheduled.get(i.symbol).state]} today</span>}
                </li>
              ))}
            </ul>
          )}
      <p className="muted tiny">From Alpha Engine (FMP calendar). Time of day isn’t given.</p>
    </section>
  )
}

export function NewsView({ day, ticker, symbols = [], onTicker = null, onOpenLive, onTriage }) {
  const [scope, setScope] = useState('all')
  const [hours, setHours] = useState(48)
  const sym = scope === 'all' ? 'ALL' : ticker
  const news = usePolling(sym ? '/v2/news' : null, { symbol: sym, hours }, 5 * 60_000)
  const backdrop = usePolling(day?.session ? '/v2/backdrop' : null, { session: day?.session }, 0)
  const [aiPoll, setAiPoll] = useState(false)
  const usage = usePolling('/v2/ai/usage', {}, aiPoll ? 60_000 : 0) // AI off: one read, no polling
  useEffect(() => { setAiPoll(Boolean(usage.data?.enabled)) }, [usage.data?.enabled])
  const aiOn = Boolean(usage.data?.enabled)
  const scheduled = scheduledByTicker(day)
  const openTrades = (day?.session === day?.today ? day?.events ?? [] : []).filter((e) => e.state === 'in_trade')
  const items = news.data?.items ?? []
  return (
    <section className="panel news" aria-label="News">
      <div className="news-toolbar">
        <div className="seg small" role="group" aria-label="Which headlines">
          <button type="button" aria-pressed={scope === 'all'} className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>All tickers</button>
          <button type="button" aria-pressed={scope === 'one'} className={scope === 'one' ? 'on' : ''} onClick={() => setScope('one')} disabled={!ticker}>{ticker ?? 'Ticker'}</button>
        </div>
        {symbols.length > 0 && onTicker && (
          <label className="select">
            <span className="sr-only">Stock</span>
            <select value={ticker ?? ''} onChange={(e) => { onTicker(e.target.value); setScope('one') }} aria-label="Stock">
              {symbols.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
        )}
        <div className="seg small" role="group" aria-label="How far back">
          {[24, 48].map((h) => <button key={h} type="button" aria-pressed={hours === h} className={hours === h ? 'on' : ''} onClick={() => setHours(h)}>{h}h</button>)}
        </div>
        <span className="muted small">From Alpaca’s news feed. Listed, not judged.</span>
        {openTrades.map((e) => (
          <button key={e.id} type="button" className="btn outline small open-trade-pill" onClick={() => onOpenLive(e.symbol)}>
            Open: {e.symbol}{e.current?.stopPrice != null ? ` · stop $${Number(e.current.stopPrice).toFixed(2)}` : ''}
          </button>
        ))}
      </div>
      <div className="news-layout">
        <div className="news-body" aria-label="Headlines">
          {news.loading && !news.data ? <p className="muted">Checking headlines…</p>
            : news.error && !news.data ? (
              <div className="retry-row">
                <p className="muted">Couldn’t check headlines just now.</p>
                <button type="button" className="btn ghost small" onClick={() => news.reload()}>Retry</button>
              </div>
            )
              : items.length === 0 ? <p className="empty-hint">No {scope === 'all' ? 'desk' : ticker} headlines in the last {hours} hours.</p>
                : (
                  <ul className="news-reader">{items.map((n) => {
                    const tags = n.symbols?.length ? n.symbols : (scope === 'one' ? [ticker] : [])
                    const hit = tags.find((s) => scheduled.has(s))
                    return (
                      <li key={n.id} className={hit ? 'touches-plan' : ''}>
                        <span className="news-meta muted tiny">
                          {ctWhen(n.publishedAt)} {zoneLabel()}{n.source ? ` · ${n.source}` : ''}
                          {tags.map((s) => (
                            <span key={s} className={`news-tag${scheduled.has(s) ? ` tag-${scheduled.get(s).state}` : ''}`} title={scheduled.has(s) ? `${STATE_LABEL[scheduled.get(s).state]} today` : undefined}>{s}</span>
                          ))}
                        </span>
                        {n.url ? <a href={n.url} target="_blank" rel="noreferrer noopener">{n.headline}</a> : <span className="headline">{n.headline}</span>}
                        {n.summary && <p className="muted small">{n.summary}</p>}
                        <div className="news-actions">
                          {tags.slice(0, 3).map((s) => (
                            <button key={s} type="button" className="btn ghost small" onClick={() => onOpenLive(s)}>Open {s} in Live</button>
                          ))}
                          {hit && aiOn && (
                            <button type="button" className="ai-chip" onClick={() => onTriage({ symbol: hit, eventId: scheduled.get(hit).eventId, headline: n.headline })}>Triage with AI</button>
                          )}
                        </div>
                      </li>
                    )
                  })}</ul>
                )}
        </div>
        <aside className="news-aside">
          <Earnings day={day} scheduled={scheduled} />
          <Releases backdrop={backdrop} />
          <Backdrop day={day} backdrop={backdrop} />
        </aside>
      </div>
    </section>
  )
}
