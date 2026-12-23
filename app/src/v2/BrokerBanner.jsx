// Missing-stop banner (Slice 1): shown in Your trade and on Live once the 90 s grace has passed.
import { CopyButton } from './alerts.jsx'
import { useAction } from './actionsUi.jsx'

/** Builds a clean stop-order ticket for thinkorswim / Schwab (or any broker) from an open position. */
export function stopOrderTicket(position) {
  const absQty = Math.abs(Number(position?.qty ?? 0))
  if (!position?.symbol || !(absQty > 0)) return null
  const covered = Math.max(0, Number(position.coveredQty ?? 0))
  const shares = position.protection === 'partial' && covered < absQty
    ? Math.max(1, Math.round((absQty - covered) * 1000) / 1000)
    : absQty
  const side = position.short ? 'BUY TO COVER' : 'SELL'
  const sym = String(position.symbol).toUpperCase()
  const stopPx = position.planStop != null && Number.isFinite(Number(position.planStop))
    ? Number(position.planStop)
    : null
  return stopPx != null
    ? `${side} ${shares} ${sym} @ $${stopPx.toFixed(2)} STOP DAY`
    : `${side} ${shares} ${sym} STOP DAY`
}

export function BrokerBanner({ position, actions }) {
  const { busy, error, run } = useAction()
  if (!position?.banner) return null
  const ticket = !position.mentalStopAt ? stopOrderTicket(position) : null
  const isSchwab = position.provider === 'schwab'
  return (
    <div className={`broker-banner${position.mentalStopAt ? ' muted' : ''}`} role={position.mentalStopAt ? 'note' : 'alert'}>
      <p className="small">{position.banner}</p>
      {!position.mentalStopAt && (
        <p className="small muted">
          {isSchwab
            ? 'CadenceDesk only reads your Schwab account. Copy and place this stop in thinkorswim / Schwab, or say you’re using a mental stop (silences alerts and marks today’s process dot).'
            : 'CadenceDesk only reads your account. Copy and place the stop at your broker, or say you’re using a mental stop (it silences the alert and shows on today’s process dot).'}
        </p>
      )}
      {ticket && <code className="broker-stop-ticket">{ticket}</code>}
      {!position.mentalStopAt && (ticket || actions?.mentalStop) && (
        <div className="broker-banner-actions">
          {ticket && <CopyButton text={ticket} label="Copy stop order" className="btn outline small" />}
          {actions?.mentalStop && (
            <button type="button" className="btn ghost small" disabled={busy} onClick={() => run(() => actions.mentalStop(position.id))}>I use a mental stop</button>
          )}
        </div>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
    </div>
  )
}
