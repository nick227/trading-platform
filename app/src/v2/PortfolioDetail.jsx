// Portfolio's right side: one trade or one broker position. Planned trades use the same Trade screen as the
// Schedule; positions and trades that only exist at the broker get a short fact list. No charts, no rules text.
import { dollars, price, ctTime, zoneLabel, longDate } from './format.js'
import { environmentBadge } from './brokerSync.js'
import { positionOf } from '../../../server/src/v2/explain.js'
import { TradeScreen } from './TradeScreen.jsx'

const accountLine = (environment) => {
  const eb = environmentBadge(environment)
  return eb?.key === 'paper' ? 'Paper account (practice money)' : eb?.key === 'live' ? 'Real-money account' : null
}

function Facts({ rows }) {
  return (
    <dl className="ts-facts tabular-nums">
      {rows.filter(Boolean).map(([k, v, tone]) => (
        <div key={k}><dt>{k}</dt><dd className={tone ?? ''}>{v}</dd></div>
      ))}
    </dl>
  )
}

function Head({ title, sub, onClose }) {
  return (
    <header className="ts-head">
      <button type="button" className="btn ghost small ts-back" onClick={onClose}>← Back</button>
      <div className="ts-title">
        <h2><span className="tabular-nums">{title}</span></h2>
        {sub && <span className="muted small">{sub}</span>}
      </div>
    </header>
  )
}

function BrokerPosition({ position, onClose, onOpenLive }) {
  const pnl = position.unrealizedPnlCents
  const stop = position.protection === 'protected'
    ? (position.stopPrice != null ? price(position.stopPrice) : 'Set')
    : position.protection === 'partial' ? 'Covers some shares'
      : position.protection === 'wider' ? 'Wider than your plan'
        : 'None at your broker'
  return (
    <section className="panel trade-screen" aria-label="Position">
      <Head title={position.symbol} sub={[accountLine(position.environment), 'From your broker'].filter(Boolean).join(' · ')} onClose={onClose} />
      <div className="ts-body">
        <Facts rows={[
          ['Shares', `${position.qty}${position.side === 'short' ? ' (short)' : ''}`],
          ['Bought at', position.avgEntryPrice != null ? price(position.avgEntryPrice) : '—'],
          ['Now', position.currentPrice != null ? price(position.currentPrice) : '—'],
          ['Open profit / loss', pnl != null ? dollars(pnl, { signed: true }) : '—', pnl > 0 ? 'up' : pnl < 0 ? 'down' : ''],
          ['Stop order', stop],
          position.accountLabel && ['Account', position.accountLabel],
        ]} />
        {onOpenLive && <div className="ts-actions"><button type="button" className="btn outline" onClick={() => onOpenLive(position.symbol)}>Open chart</button></div>}
      </div>
    </section>
  )
}

function BrokerOnlyTrade({ detail, onClose, onOpenLive }) {
  const ev = detail.event
  const pos = positionOf(ev.fills ?? [])
  return (
    <section className="panel trade-screen" aria-label="Trade">
      <Head title={ev.symbol}
        sub={[detail.session ? longDate(detail.session) : null, accountLine(detail.classification?.environment), 'Not on your schedule'].filter(Boolean).join(' · ')}
        onClose={onClose} />
      <div className="ts-body">
        {pos && (
          <Facts rows={[
            ['Shares', String(pos.qty)],
            ['Bought at', price(pos.buy)],
            pos.sell != null && ['Sold at', price(pos.sell)],
            pos.pnlCents != null && ['Result', dollars(pos.pnlCents, { signed: true }), pos.pnlCents >= 0 ? 'up' : 'down'],
          ]} />
        )}
        <ul className="ts-fills tabular-nums" aria-label="Buys and sells">
          {(ev.fills ?? []).map((f) => (
            <li key={f.id}>
              {f.side === 'buy' ? 'Bought' : 'Sold'} {f.qty} at {price(f.price)}
              <span className="muted small"> · {ctTime(f.filledAt)} {zoneLabel()} · {f.source === 'broker' || f.source === 'paper' ? 'from your broker' : 'entered by you'}</span>
            </li>
          ))}
        </ul>
        {onOpenLive && ev.symbol && <div className="ts-actions"><button type="button" className="btn outline" onClick={() => onOpenLive(ev.symbol)}>Open chart</button></div>}
      </div>
    </section>
  )
}

/**
 * @param {object} p
 * @param {object|null} p.position    a broker position row (from Portfolio)
 * @param {object|null} p.detail      GET /v2/trades/:id result
 */
export function PortfolioDetail({ position = null, detail = null, loading = false, error = null, day, actions, onClose, onOpenLive }) {
  if (position) return <BrokerPosition position={position} onClose={onClose} onOpenLive={onOpenLive} />
  if (loading && !detail) return <section className="panel trade-screen" aria-label="Trade"><p className="muted ts-body">Loading…</p></section>
  if (error && !detail) {
    return (
      <section className="panel trade-screen" aria-label="Trade">
        <Head title="Trade" onClose={onClose} />
        <p className="error small ts-body" role="alert">{error}</p>
      </section>
    )
  }
  if (!detail?.event) return null
  if (!detail.event.current) return <BrokerOnlyTrade detail={detail} onClose={onClose} onOpenLive={onOpenLive} />
  // A planned trade: the Trade screen, on the trade's own day.
  const tradeDay = { ...(day ?? {}), session: detail.session ?? day?.session,
    plan: detail.prediction ? { ...(day?.plan ?? {}), predictions: [detail.prediction] } : day?.plan }
  return (
    <TradeScreen key={`${detail.event.id}:${detail.event.current.id}`} item={{ kind: 'event', event: detail.event }}
      day={tradeDay} actions={actions} onClose={onClose} onOpenLive={onOpenLive} />
  )
}
