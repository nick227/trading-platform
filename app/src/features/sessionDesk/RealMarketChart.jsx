import SetupPatternOverlay from './SetupPatternOverlay'
import { tradingViewSymbol } from './instruments.js'
import { DEFAULT_PLAYBOOK } from './playbooks.js'

function widgetSrc(symbol, interval) {
  const config = {
    autosize: true,
    symbol: tradingViewSymbol(symbol),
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
    support_host: 'https://www.tradingview.com',
    width: '100%',
    height: '100%'
  }
  return `https://www.tradingview-widget.com/embed-widget/advanced-chart/?locale=en#${encodeURIComponent(JSON.stringify(config))}`
}

/** TradingView advanced chart with optional educational pattern overlay. */
export default function RealMarketChart({
  symbol,
  interval = '5',
  patternOn = true,
  playbookId = DEFAULT_PLAYBOOK
}) {
  return (
    <div className="desk-tv" aria-label={`${symbol} 5-minute market chart`}>
      <div className="desk-tv-stage">
        <div className="tradingview-widget-container desk-tv-host">
          <iframe
            key={`${symbol}-${interval}`}
            title={`${symbol} 5-minute market chart`}
            src={widgetSrc(symbol, interval)}
            scrolling="no"
            frameBorder="0"
            allowTransparency="true"
          />
        </div>
        <SetupPatternOverlay active={patternOn} playbookId={playbookId} />
      </div>
    </div>
  )
}
