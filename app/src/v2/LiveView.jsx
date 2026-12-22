// Live (L1): the active ticker's full-width chart with the plan lines of the block Live follows, and a quiet
// Context strip of the facts affecting this trade right now. The trade itself is managed in the right rail (the
// same morphing Details card as Schedule). Spread stays hidden until full-market (SIP) quotes are wired.
import { useEffect, useRef, useState } from 'react'
import { usePolling } from './api.js'
import { LiveChart } from './LiveChart.jsx'
import { dollars, price } from './format.js'
import { planFor } from './live.js'
import { nextEarnings, openHeat } from './phase.js'
import { Gloss } from './Gloss.jsx'
import { Review } from './Review.jsx'

const dayName = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' })

function sessionNote(day, live) {
  const s = day?.session
  if (!s) return ''
  if (live) return 'Live · IEX prices'
  if (s === day.today) return 'Market closed'
  return s > day.today ? `Upcoming · ${dayName(s)} — no prices yet` : `Replay · ${dayName(s)}`
}

const STATE_LABEL = { in_trade: 'In trade', watching: 'Watching', planned: 'Planned' }

function TickerTabs({ day, ticker, onTicker }) {
  const symbols = day?.feed?.symbols ?? []
  const stateOf = (sym) => {
    const states = (day?.events ?? []).filter((e) => e.symbol === sym).map((e) => e.state)
    return ['in_trade', 'watching', 'planned'].find((s) => states.includes(s)) ?? null
  }
  const row = useRef(null)
  // With 15 tickers the row scrolls: keep the active one in view.
  useEffect(() => { row.current?.querySelector?.('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }) }, [ticker, symbols.length])
  return (
    <div className="ticker-tabs" role="tablist" aria-label="Ticker" ref={row}>
      {symbols.map((s) => {
        const st = stateOf(s.symbol)
        return (
          <button key={s.symbol} type="button" role="tab" aria-selected={s.symbol === ticker} className={s.symbol === ticker ? 'on' : ''} onClick={() => onTicker(s.symbol)}>
            <span className="sym">{s.symbol}</span>
            {s.lastPrice != null && <span className="muted tiny">{price(s.lastPrice)}</span>}
            {s.slot === 'polling' && <span className="muted tiny" title="Past the 30-stock live limit: checked every 15 s">delayed</span>}
            {s.radar && s.slot !== 'polling' && <span className="muted tiny" title="Radar: priced while it’s open in Live">radar</span>}
            {st && <span className={`state-dot state-${st}`} title={STATE_LABEL[st]} aria-label={STATE_LABEL[st]} />}
          </button>
        )
      })}
    </div>
  )
}

const shortDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })

/** Measured facts only — each stat says where it comes from in its tooltip. */
export function ContextStrip({ day, ticker, levels }) {
  const five = levels?.fiveDay
  const earn = nextEarnings(day, ticker)
  const heat = openHeat(day)
  const sym = day?.feed?.symbols?.find((s) => s.symbol === ticker)
  const earningsCovered = !sym || sym.earningsChecked !== false
  return (
    <dl className="context-strip" aria-label="Context">
      <div title={five ? `Highest high and lowest low of the 5 sessions before this one (${shortDate(five.sessions[0].d)} – ${shortDate(five.sessions.at(-1).d)}), SIP daily bars` : 'Needs daily history'}>
        <dt>5 days <Gloss term="fiveDay" /></dt><dd>{five ? `${price(five.low)} – ${price(five.high)}` : '—'}</dd>
      </div>
      <div title={levels?.typicalSessions ? `Average high-to-low over the last ${levels.typicalSessions} sessions` : 'Needs daily history'}>
        <dt>Typical day <Gloss term="typicalDay" /></dt><dd>{levels?.typicalRange != null ? `${price(levels.typicalRange)} high-to-low` : '—'}</dd>
      </div>
      <div title={earningsCovered ? 'Earnings dates from Alpha Engine (FMP calendar); time of day isn’t given' : 'Earnings dates cover the core 10 only for now'}>
        <dt>Earnings</dt>
        <dd className={earn?.days != null && earn.days <= 3 ? 'warn' : ''}>
          {!earningsCovered ? 'Not checked' : earn == null ? 'Couldn’t check' : earn.date == null ? 'None in the next 90 days' : earn.days === 0 ? 'Today' : `${shortDate(earn.date)} · ${earn.days} day${earn.days === 1 ? '' : 's'}`}
        </dd>
      </div>
      <div title="What your open trades lose if every get-out hits, against today’s loss budget left">
        <dt>Open heat <Gloss term="openHeat" /></dt>
        <dd className={heat.budgetLeftCents != null && heat.cents > heat.budgetLeftCents ? 'warn' : ''}>
          {heat.trades ? `${dollars(heat.cents)} at stake` : 'No open trades'}
          {heat.budgetLeftCents != null && <span className="sub muted">{heat.trades ? `${heat.trades} open · ` : ''}{dollars(heat.budgetLeftCents)} loss budget left</span>}
        </dd>
      </div>
    </dl>
  )
}

/** The block Live follows, as a full event (with fills), or null. */
function followedEvent(day, selected) {
  return selected?.id?.startsWith('event:') ? day?.events?.find((e) => `event:${e.id}` === selected.id) ?? null : null
}

export function LiveView({ day, ticker, onTicker, selected, actions }) {
  const session = day?.session
  const live = Boolean(day?.marketOpen && session === day?.today)
  const chart = usePolling(ticker && session ? '/v2/chart' : null, { symbol: ticker, session }, live ? 5_000 : 0)
  const [minutes, setMinutes] = useState(null)
  const [showPath, setShowPath] = useState(false)
  const plan = planFor(day, selected)
  const feed = day?.feed?.symbols?.find((s) => s.symbol === ticker)
  const event = followedEvent(day, selected)
  const closed = event && event.state === 'done' && (event.fills ?? []).some((f) => f.side === 'sell')
  const [drawerOpen, setDrawerOpen] = useState(true)
  const armed = (day?.session === day?.today ? day?.events ?? [] : []).some((e) => ['watching', 'in_trade'].includes(e.state))
  return (
    <section className="panel live" aria-label="Live">
      <TickerTabs day={day} ticker={ticker} onTicker={onTicker} />
      <div className="live-head">
        <h2>{ticker ?? '—'}</h2>
        {feed?.lastPrice != null && <strong className="live-price">{price(feed.lastPrice)}</strong>}
        <span className="muted small">{sessionNote(day, live)}</span>
        <div className="spacer" />
        {plan && (
          <label className="path-toggle"><input type="checkbox" checked={showPath} onChange={(e) => setShowPath(e.target.checked)} />Show expected path</label>
        )}
        <div className="seg small" role="group" aria-label="Candle size">
          {[[null, 'Auto'], [1, '1m'], [5, '5m']].map(([v, label]) => (
            <button key={label} type="button" aria-pressed={minutes === v} className={minutes === v ? 'on' : ''} onClick={() => setMinutes(v)}>{label}</button>
          ))}
        </div>
      </div>
      <ContextStrip day={day} ticker={ticker} levels={chart.data?.levels} />
      <LiveChart chart={chart.data} plan={plan} showPath={Boolean(plan) && showPath} minutes={minutes}
        nowMs={live ? Date.parse(day.now) : null} lastPrice={live && feed?.state === 'LIVE' ? feed.lastPrice : null}
        fills={event?.fills ?? []} loading={chart.loading} error={chart.error} />
      {!plan && !armed && <p className="muted small live-foot empty-hint">No active block is selected for this session. Choose a setup in Schedule and select Open in Live, or switch tickers above to inspect price levels.</p>}
      {!plan && armed && <p className="muted small live-foot">No trade block is planned for {ticker} in this session. Symbols with active blocks are marked in the ticker tabs above.</p>}
      {closed && (
        <div className={`review-drawer${drawerOpen ? ' open' : ''}`}>
          <button type="button" className="drawer-handle" aria-expanded={drawerOpen} onClick={() => setDrawerOpen((x) => !x)}>
            {drawerOpen ? 'Hide review' : 'Show review'}
          </button>
          {drawerOpen && <Review event={event} day={day} bars={chart.data?.bars ?? null} feed={chart.data?.feed ?? null} actions={actions} />}
        </div>
      )}
      {showPath && plan && <p className="muted small live-foot">Dashed path is an illustrative shape, not a forecast.</p>}
    </section>
  )
}
