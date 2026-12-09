import { useEffect, useState } from 'react'
import { get } from '../../api/client'
import RealMarketChart from './RealMarketChart'
import { price } from './copy.js'
import { DEFAULT_PLAYBOOK, playbookOf } from './playbooks.js'

function DailyHistoryFallback({ symbol, selectedDate }) {
  const [state, setState] = useState({ status: 'loading', bars: [] })

  useEffect(() => {
    let cancel = false
    setState({ status: 'loading', bars: [] })
    get(`/history/${encodeURIComponent(symbol)}?range=3M&interval=1D`)
      .then((res) => {
        if (cancel) return
        const rows = Array.isArray(res) ? res : (res?.bars ?? res?.history ?? [])
        const upToDate = rows.filter(row => {
          const d = String(row.date ?? row.timestamp ?? '').slice(0, 10)
          return d && d <= selectedDate
        })
        setState({ status: 'ready', bars: upToDate.slice(-30) })
      })
      .catch(() => {
        if (!cancel) setState({ status: 'unavailable', bars: [] })
      })
    return () => { cancel = true }
  }, [symbol, selectedDate])

  if (state.status === 'loading') {
    return <div className="desk-bars-empty"><p>Loading daily context for {symbol}…</p></div>
  }
  if (!state.bars.length) {
    return (
      <div className="desk-bars-empty" role="status">
        <p>Intraday bars were not recorded for {selectedDate}.</p>
      </div>
    )
  }

  const latest = state.bars.at(-1)
  return (
    <div className="desk-bars-empty" role="status">
      <p><strong>{symbol} daily close</strong> ({String(latest.date ?? latest.timestamp ?? selectedDate).slice(0, 10)}): {price(latest.close ?? latest.c)}</p>
    </div>
  )
}

/**
 * Integrated market chart with toggleable educational pattern overlay.
 */
export default function DeskChart({
  symbol = 'SPY',
  selectedDate = null,
  isToday = true,
  playbookId = DEFAULT_PLAYBOOK
}) {
  const [patternOn, setPatternOn] = useState(true)
  const setup = playbookOf(playbookId)

  return (
    <section className="desk-chart" aria-label={isToday ? 'Market chart' : 'Historical session chart'}>
      <div className="desk-chart__toolbar">
        <div className="desk-chart__meta">
          <span className="desk-chart__title">
            {isToday ? `${symbol} · 5-minute chart (15-minute delay)` : `${symbol} · Daily closing prices`}
          </span>
        </div>
        {isToday && (
          <button
            type="button"
            className="tl-btn tl-btn--quiet tl-btn--sm"
            aria-pressed={patternOn}
            aria-label={patternOn ? 'Hide example drawing' : 'Show example drawing'}
            onClick={() => setPatternOn((v) => !v)}
          >
            {patternOn ? 'Hide example drawing' : 'Show example drawing'}
          </button>
        )}
      </div>

      {isToday ? (
        <RealMarketChart symbol={symbol} interval="5" patternOn={patternOn} playbookId={playbookId} />
      ) : (
        <DailyHistoryFallback symbol={symbol} selectedDate={selectedDate} />
      )}
      <p className="desk-chart__note">
        {isToday ? 'The chart shows 5-minute prices. ' : ''}
        {setup.measured
          ? 'The historical study below uses daily closing prices, so the two are not directly comparable.'
          : 'This setup is not measured on daily prices; the example drawing is for learning only.'}
      </p>
    </section>
  )
}
