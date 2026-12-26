import { useRef, useState } from 'react'

export const SKIP_REASONS = [['news', 'News'], ['chop', 'Choppy'], ['late', 'Too late'], ['other', 'Other']]

/** Shared busy/error handling for the panel's buttons. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  // A ref, not state: a fast double click lands before React re-renders the disabled button.
  const inFlight = useRef(false)
  const run = async (fn) => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true); setError(null)
    try { await fn() } catch (err) { setError(err.message) } finally { inFlight.current = false; setBusy(false) }
  }
  return { busy, error, run }
}

export function SkipPicker({ busy, onSkip, onCancel }) {
  return (
    <div className="skip-picker" role="group" aria-label="Why skip?">
      <span className="muted small">Why skip?</span>
      {SKIP_REASONS.map(([k, label]) => (
        <button key={k} type="button" className="btn outline small" disabled={busy} onClick={() => onSkip(k)}>{label}</button>
      ))}
      <button type="button" className="btn ghost small" onClick={onCancel}>Cancel</button>
    </div>
  )
}
