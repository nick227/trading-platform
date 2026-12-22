// Live (L0): the active ticker's chart, big, with the plan lines of the block Live follows. The trade itself is
// managed in the right rail (the same Details panel as Schedule). L1 adds the trade rail and nested Context.
import { useState } from 'react'
import { usePolling } from './api.js'
import { CandleChart, LEVEL_LINES } from './CandleChart.jsx'
import { price } from './format.js'
import { planFor } from './live.js'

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
      <div className="live-chart">
        <CandleChart chart={chart.data} plan={plan} showPath={Boolean(plan) && showPath} minutes={minutes}
          nowMs={live ? Date.parse(day.now) : null} loading={chart.loading} error={chart.error} />
      </div>
      <div className="chart-legend">
        {plan ? LEVEL_LINES.map(([k, label, color]) => (
          <span key={k}><i style={{ background: color }} />{label} {price(plan[k])}</span>
        )) : <span className="muted small">No plan for {ticker} today — pick a block on Schedule, or plan one of its ideas from the right.</span>}
      </div>
    </section>
  )
}
