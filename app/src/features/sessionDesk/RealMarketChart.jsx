import { useEffect, useRef } from 'react'
import { tradingViewSymbol } from './instruments.js'
import SetupPatternOverlay from './SetupPatternOverlay'

const SCRIPT = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js'

/** Quiet TradingView advanced chart — no top toolbar, no symbol picker. */
export default function RealMarketChart({
  symbol,
  interval = '5',
  patternOn = true,
  chart = null,
  playbookId
}) {
  const host = useRef(null)
  const tvSymbol = tradingViewSymbol(symbol)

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
      hide_top_toolbar: true,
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
        <SetupPatternOverlay active={patternOn} chart={chart} playbookId={playbookId} />
      </div>
    </div>
  )
}
