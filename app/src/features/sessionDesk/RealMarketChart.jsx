import { useEffect, useRef } from 'react'
import { instrumentOf, tradingViewContract, tradingViewSymbol } from './instruments.js'
import { planOverlayLevels } from './planOverlay.js'

const SCRIPT = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js'

/** Lightweight TradingView advanced chart with an HTML plan-proposal overlay. */
export default function RealMarketChart({ symbol, interval = '5', chart = null }) {
  const host = useRef(null)
  const instrument = instrumentOf(symbol)
  const tvSymbol = tradingViewSymbol(symbol)
  const contract = tradingViewContract(symbol)
  const proposals = planOverlayLevels(chart)

  useEffect(() => {
    const root = host.current
    if (!root) return undefined
    root.innerHTML = ''
    const widget = document.createElement('div')
    widget.className = 'tradingview-widget-container__widget'
    root.appendChild(widget)
    const script = document.createElement('script')
    script.src = SCRIPT
    script.type = 'text/javascript'
    script.async = true
    script.text = JSON.stringify({
      autosize: true,
      symbol: tvSymbol,
      interval,
      timezone: 'America/New_York',
      theme: 'light',
      style: '1',
      locale: 'en',
      backgroundColor: '#ffffff',
      gridColor: 'rgba(23, 23, 26, 0.06)',
      hide_top_toolbar: false,
      hide_side_toolbar: true,
      allow_symbol_change: false,
      save_image: false,
      calendar: false,
      support_host: 'https://www.tradingview.com'
    })
    root.appendChild(script)
    return () => { root.innerHTML = '' }
  }, [tvSymbol, interval])

  return (
    <div className="desk-tv" aria-label={`${symbol} 5-minute market chart`}>
      <div className="desk-tv-stage">
        <div className="tradingview-widget-container desk-tv-host" ref={host} />
      </div>
      {proposals.length > 0 && (
        <aside className="desk-tv-overlay" aria-label="Plan proposals">
          <p className="desk-tv-overlay-kicker">Plan proposals</p>
          <ul className="desk-tv-proposals">
            {proposals.map(item => (
              <li key={item.id} className={`desk-tv-proposal desk-tv-proposal--${item.tone}`}>
                <span className="desk-tv-proposal-swatch" aria-hidden="true" />
                <span className="desk-tv-proposal-copy">
                  <span className="desk-tv-proposal-label">{item.label}</span>
                  <span className="desk-tv-proposal-value">{item.value}</span>
                  <span className="desk-tv-proposal-hint">{item.hint}</span>
                </span>
              </li>
            ))}
          </ul>
        </aside>
      )}
      <p className="desk-tv-note">
        {instrument?.chartNote ?? 'Live market'} · verify price action against the plan ·{' '}
        <a href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(contract)}`} target="_blank" rel="noreferrer">
          Open {contract} on TradingView
        </a>
      </p>
    </div>
  )
}
