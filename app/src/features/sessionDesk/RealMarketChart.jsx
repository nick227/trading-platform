import { useEffect, useRef } from 'react'
import { instrumentOf, tradingViewContract, tradingViewSymbol } from './instruments.js'

const SCRIPT = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js'

/** Lightweight TradingView advanced chart for live/historical candles. */
export default function RealMarketChart({ symbol, interval = '5' }) {
  const host = useRef(null)
  const instrument = instrumentOf(symbol)
  const tvSymbol = tradingViewSymbol(symbol)
  const contract = tradingViewContract(symbol)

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
      <div className="tradingview-widget-container desk-tv-host" ref={host} />
      <p className="desk-tv-note">
        {instrument?.chartNote ?? 'Live market'} · verify price action against the plan ·{' '}
        <a href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(contract)}`} target="_blank" rel="noreferrer">
          Open {contract} on TradingView
        </a>
      </p>
    </div>
  )
}
