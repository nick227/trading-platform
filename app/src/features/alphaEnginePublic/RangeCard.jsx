import { Link } from 'react-router-dom'

/**
 * A stock's normal week, from Alpha Engine research-context v1.2. Reused by the public Alpha Engine page and the
 * asset page. Renders nothing without a 5-session range: the caller decides what an absent card means.
 * Describes move size, never direction.
 */
const money = (x) => `$${Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`

export function marketLabel(vix) {
  if (typeof vix !== 'number') return null
  return vix < 20 ? 'calm' : vix < 30 ? 'elevated' : 'stressed'
}

function moveWords(m) {
  if (typeof m !== 'number') return null
  if (m >= 2.5) return 'a big move'
  if (m >= 1) return 'a busier day than usual'
  if (m >= 0.5) return 'an ordinary day'
  return 'a quiet day'
}

function RangeBar({ close, lo80, hi80, lo50, hi50 }) {
  const extent = Math.max(close - lo80, hi80 - close) * 1.15
  const x = (v) => 50 + ((v - close) / extent) * 50
  const label = `80% range ${money(lo80)} to ${money(hi80)}; 50% range ${money(lo50)} to ${money(hi50)}; last close ${money(close)}`
  return (
    <div className="aep-rangebar" role="img" aria-label={label}>
      <span className="aep-rangebar__band aep-rangebar__band--80" style={{ left: `${x(lo80)}%`, width: `${x(hi80) - x(lo80)}%` }} />
      <span className="aep-rangebar__band aep-rangebar__band--50" style={{ left: `${x(lo50)}%`, width: `${x(hi50) - x(lo50)}%` }} />
      <span className="aep-rangebar__close" style={{ left: `${x(close)}%` }} />
      <span className="aep-rangebar__end aep-rangebar__end--lo tl-num" style={{ left: `${x(lo80)}%` }}>{money(lo80)}</span>
      <span className="aep-rangebar__end aep-rangebar__end--hi tl-num" style={{ left: `${x(hi80)}%` }}>{money(hi80)}</span>
    </div>
  )
}

export default function RangeCard({ context, showBadge = true }) {
  const range = context?.priceRange
  const h5 = range?.horizons?.['5']
  if (!h5) return null
  const close = range.close
  const half = h5.width80Pct / 2
  const halfDollars = (h5.upper80 - h5.lower80) / 2
  const reliability = (context.rangeReliability?.historicalSimulation ?? []).find((c) => c.horizonSessions === 5)
  const vix = context.marketState?.vixClose
  const mood = marketLabel(vix)
  const move = context.baseRates?.state?.move1?.value
  const words = moveWords(move)
  const history = context.baseRates?.summary
  const stale = range.featureSession && context.asOfSession && range.featureSession !== context.asOfSession

  return (
    <article className="card card-pad-md aep-rangecard" data-testid="range-card">
      <header className="aep-rangecard__head">
        <div>
          <h3 className="aep-rangecard__symbol">{context.symbol}</h3>
          <p className="tl-small tl-muted">
            Closed at <span className="tl-num">{money(close)}</span> on {range.featureSession}
            {stale ? ' (latest forecast)' : ''}
          </p>
        </div>
        {showBadge ? <Link className="aep-badge" to="/alpha-engine">Powered by Alpha Engine</Link> : null}
      </header>

      <p className="aep-rangecard__lead">
        A normal week: <strong className="tl-num">±{pct(half)}</strong>
        <span className="tl-muted"> (±{money(halfDollars)} a share)</span>
      </p>
      <RangeBar close={close} lo80={h5.lower80} hi80={h5.upper80} lo50={h5.lower50} hi50={h5.upper50} />
      <p className="tl-small tl-muted aep-rangecard__legend">
        Darker: where it lands half the time. Lighter: 4 weeks in 5. Line: last close.
      </p>

      <dl className="aep-facts">
        {words ? (
          <div>
            <dt>Today</dt>
            <dd><span className="tl-num">{move.toFixed(1)}×</span> its usual daily move: {words}</dd>
          </div>
        ) : null}
        {mood ? (
          <div>
            <dt>Market</dt>
            <dd>{mood[0].toUpperCase() + mood.slice(1)} (VIX <span className="tl-num">{vix.toFixed(1)}</span>)</dd>
          </div>
        ) : null}
        {history ? (
          <div>
            <dt>History</dt>
            <dd>{history}</dd>
          </div>
        ) : null}
      </dl>

      <footer className="aep-rangecard__foot tl-small tl-muted">
        {reliability ? (
          <p>
            Ranges like this held about <span className="tl-num">{Math.round(reliability.coverage80 * 100)}%</span> of
            weeks in testing (target 80%), measured across all stocks, not just {context.symbol}.
          </p>
        ) : null}
        <p>It describes how far {context.symbol} usually moves, not which way.</p>
      </footer>
    </article>
  )
}
