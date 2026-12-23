// Missing-stop banner (Slice 1): shown in Your trade and on Live once the 90 s grace has passed.
import { useAction } from './actionsUi.jsx'

export function BrokerBanner({ position, actions }) {
  const { busy, error, run } = useAction()
  if (!position?.banner) return null
  return (
    <div className={`broker-banner${position.mentalStopAt ? ' muted' : ''}`} role={position.mentalStopAt ? 'note' : 'alert'}>
      <p className="small">{position.banner}</p>
      {!position.mentalStopAt && (
        <p className="small muted">CadenceDesk only reads your account. Add the stop at your broker, or say you’re using a mental stop (it silences the alert and shows on today’s process dot).</p>
      )}
      {!position.mentalStopAt && actions?.mentalStop && (
        <button type="button" className="btn ghost small" disabled={busy} onClick={() => run(() => actions.mentalStop(position.id))}>I use a mental stop</button>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
    </div>
  )
}
