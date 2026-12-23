// Single adaptive "Your Day" strip replacing scattered after-hours / core-loop / Start Day banners.
// Shows the one highest-priority next physical click based on the user's real session state.
import { dollars, price } from './format.js'
import { money, positionOf } from '../../../server/src/v2/explain.js'

export function DayNextStrip({
  day,
  ideasCount = 0,
  canTrySample = false,
  onOpenIdeas,
  onScheduleNew,
  onWatchAll,
  onOpenLive,
  onReviewDay,
  onPlanTomorrow,
  onTrySample,
}) {
  if (!day?.calendar) return null
  const viewingToday = day.session === day.today
  const events = (day.events ?? []).filter((e) => e.kind === 'trade' && e.current)
  const fillsCount = events.reduce((n, ev) => n + (ev.fills?.length ?? 0), 0)
  const openEv = events.find((e) => e.state === 'in_trade') ?? null
  const watchEv = events.find((e) => e.state === 'watching') ?? null
  const planned = events.filter((e) => e.state === 'planned' && e.current?.sizedQty > 0)
  const feedMap = new Map((day.feed?.symbols ?? []).map((s) => [s.symbol, s]))
  const isLive = Boolean(day.marketOpen && viewingToday)

  let text = null
  let cta = null
  let secondary = null

  if (openEv) {
    const f = feedMap.get(openEv.symbol)
    const lp = isLive && f?.state === 'LIVE' && f?.lastPrice != null ? Number(f.lastPrice) : null
    const entry = openEv.current?.entryPrice != null ? Number(openEv.current.entryPrice) : null
    const stop = openEv.current?.stopPrice != null ? Number(openEv.current.stopPrice) : null
    const pos = positionOf(openEv.fills ?? [], entry, stop)
    const pnl = pos && pos.openQty > 0 && lp != null ? Math.round((lp - pos.buy) * pos.openQty * 100) : null
    text = (
      <>
        <strong>In {openEv.symbol}</strong>
        {pnl != null && <> · <span className={pnl >= 0 ? 'up' : 'down'}>{money(pnl, { signed: true })}</span></>}
        {stop != null && <> · Stop {price(stop)}</>}
      </>
    )
    cta = onOpenLive ? { label: 'Manage in Live →', kind: 'primary', onClick: () => onOpenLive(openEv.symbol) } : null
  } else if (watchEv && isLive) {
    const f = feedMap.get(watchEv.symbol)
    const lp = f?.state === 'LIVE' && f?.lastPrice != null ? Number(f.lastPrice) : null
    const entry = watchEv.current?.entryPrice != null ? Number(watchEv.current.entryPrice) : null
    const dist = lp != null && entry != null
      ? (lp >= entry ? 'at/above entry' : `${price(entry - lp)} away`)
      : null
    text = (
      <>
        <strong>Watching {watchEv.symbol}</strong>
        {entry != null && <> @ {price(entry)}</>}
        {dist && <> <span className="muted">({dist})</span></>}
      </>
    )
    cta = onOpenLive ? { label: 'Open Live →', kind: 'primary', onClick: () => onOpenLive(watchEv.symbol) } : null
  } else if ((!day.marketOpen || day.session < day.today) && fillsCount > 0) {
    const closedTrades = events.filter((e) => (e.fills ?? []).length > 0).length
    const realized = day.risk?.realizedPnlCents
    text = (
      <>
        <strong>Session closed</strong> · {closedTrades} trade{closedTrades === 1 ? '' : 's'} logged
        {realized != null && realized !== 0 && <> · <span className={realized >= 0 ? 'up' : 'down'}>{dollars(realized, { signed: true })}</span></>}
      </>
    )
    cta = onReviewDay ? { label: 'Review today →', kind: 'primary', onClick: onReviewDay } : null
  } else if (viewingToday && !day.marketOpen && fillsCount === 0) {
    text = <strong>Market closed</strong>
    cta = onPlanTomorrow ? { label: 'Plan tomorrow’s session →', kind: 'primary', onClick: onPlanTomorrow } : null
    secondary = canTrySample && onTrySample ? { label: 'Try a sample day', onClick: onTrySample } : null
  } else if (viewingToday && planned.length > 0 && !watchEv) {
    text = (
      <>
        <strong>Next:</strong> {planned.length} trade{planned.length === 1 ? '' : 's'} scheduled — turn on alerts before entry
      </>
    )
    cta = onWatchAll ? { label: 'Watch all', kind: 'go', onClick: () => onWatchAll(planned) } : null
  } else if (events.length === 0 && ideasCount > 0) {
    text = (
      <>
        <strong>Next:</strong> Pick 1–3 trades from Ideas ({ideasCount} ready)
      </>
    )
    cta = onOpenIdeas ? { label: 'Browse Ideas', kind: 'primary', onClick: onOpenIdeas } : null
  } else if (events.length === 0) {
    text = <><strong>Next:</strong> Schedule your first trade</>
    cta = onScheduleNew ? { label: '+ Schedule trade', kind: 'primary', onClick: onScheduleNew } : null
    secondary = canTrySample && onTrySample ? { label: 'Try a sample day', onClick: onTrySample } : null
  } else {
    return null
  }

  return (
    <div className="your-day-strip" role="status" aria-label="Your day next step">
      <span className="your-day-text">{text}</span>
      <span className="your-day-actions">
        {secondary && (
          <button type="button" className="btn outline small" onClick={secondary.onClick}>{secondary.label}</button>
        )}
        {cta && (
          <button type="button" className={`btn ${cta.kind} small`} onClick={cta.onClick}>{cta.label}</button>
        )}
      </span>
    </div>
  )
}
