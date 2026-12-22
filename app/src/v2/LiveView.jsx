// Live (L1): the active ticker's full-width chart with the plan lines of the block Live follows, and a quiet
// Context strip of the facts affecting this trade right now. The trade itself is managed in the right rail (the
// same morphing Details card as Schedule). Spread stays hidden until full-market (SIP) quotes are wired.
import { useState } from 'react'
import { usePolling } from './api.js'
import { LiveChart } from './LiveChart.jsx'
import { dollars, price } from './format.js'
import { planFor } from './live.js'
import { nextEarnings, openHeat } from './phase.js'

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
  return (
    <div className="ticker-tabs" role="tablist" aria-label="Ticker">
      {symbols.map((s) => {
        const st = stateOf(s.symbol)
        return (
          <button key={s.symbol} type="button" role="tab" aria-selected={s.symbol === ticker} className={s.symbol === ticker ? 'on' : ''} onClick={() => onTicker(s.symbol)}>
            <span className="sym">{s.symbol}</span>
            {s.lastPrice != null && <span className="muted tiny">{price(s.lastPrice)}</span>}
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
  return (
    <dl className="context-strip" aria-label="Context">
      <div title={five ? `Highest high and lowest low of the 5 sessions before this one (${shortDate(five.sessions[0].d)} – ${shortDate(five.sessions.at(-1).d)}), SIP daily bars` : 'Needs daily history'}>
        <dt>5 days</dt><dd>{five ? `${price(five.low)} – ${price(five.high)}` : '—'}</dd>
      </div>
      <div title={levels?.typicalSessions ? `Average high-to-low over the last ${levels.typicalSessions} sessions` : 'Needs daily history'}>
        <dt>Typical day</dt><dd>{levels?.typicalRange != null ? `${price(levels.typicalRange)} high-to-low` : '—'}</dd>
      </div>
      <div title="Earnings dates from Alpha Engine (FMP calendar); time of day isn’t given">
        <dt>Earnings</dt>
        <dd className={earn?.days != null && earn.days <= 3 ? 'warn' : ''}>
          {earn == null ? 'Couldn’t check' : earn.date == null ? 'None in the next 90 days' : earn.days === 0 ? 'Today' : `${shortDate(earn.date)} · ${earn.days} day${earn.days === 1 ? '' : 's'}`}
        </dd>
      </div>
      <div title="What your open trades lose if every get-out hits, against today’s loss budget left">
        <dt>Open heat</dt>
        <dd className={heat.budgetLeftCents != null && heat.cents > heat.budgetLeftCents ? 'warn' : ''}>
          {heat.trades ? `${dollars(heat.cents)} at stake` : 'No open trades'}
          {heat.budgetLeftCents != null && <span className="sub muted">{heat.trades ? `${heat.trades} open · ` : ''}{dollars(heat.budgetLeftCents)} loss budget left</span>}
        </dd>
      </div>
    </dl>
  )
}

export function LiveView({ day, ticker, onTicker, selected }) {
  const session = day?.session
  const live = Boolean(day?.marketOpen && session === day?.today)
  const chart = usePolling(ticker && session ? '/v2/chart' : null, { symbol: ticker, session }, live ? 5_000 : 0)
  const [minutes, setMinutes] = useState(null)
  const [showPath, setShowPath] = useState(false)
  const plan = planFor(day, selected)
  const feed = day?.feed?.symbols?.find((s) => s.symbol === ticker)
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
        loading={chart.loading} error={chart.error} />
      {!plan && <p className="muted small live-foot">No plan for {ticker} today. Pick a block on Schedule, or plan one of its ideas on the right.</p>}
      {showPath && plan && <p className="muted small live-foot">Dashed path is an illustrative shape, not a forecast.</p>}
    </section>
  )
}
