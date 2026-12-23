// 1-step "+ Plan trade" modal: Ticker, Entry / Stop / Target, Time window, live share & dollar-risk sizing.
// Primary CTA schedules directly onto the grid (state: 'planned'); secondary saves to Drafts (state: 'unscheduled').
import { useEffect, useMemo, useRef, useState } from 'react'
import { zoneShiftMin } from '../../../server/src/v2/displayTime.js'
import { ctMinutes, dollars, longDate, zoneLabel } from './format.js'
import { ctTimeToIso } from './tray.js'
import { sizeLong } from './sizing.js'
import { placeWarning } from './budgetCopy.js'

const OTHER = '__other__'
const hhmm = (min) => {
  const clamped = Math.max(0, Math.min(23 * 60 + 55, Math.round(min)))
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`
}
const blankToNull = (o) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, x === '' ? null : x]))

/** Default 1-hour window starting at `startMinCt` (or the next half hour after now / open), clamped inside the session. */
export function defaultPlanWindow(day, startMinCt = null) {
  const open = day?.calendar ? ctMinutes(day.calendar.openAt) : 510
  const closeOutMin = day?.calendar
    ? ctMinutes(day.calendar.closeAt) - (day?.risk?.closeOutMinutesBeforeClose ?? 5)
    : 895
  let start
  if (startMinCt != null) {
    start = Math.max(open, Math.min(closeOutMin - 15, startMinCt))
  } else {
    const now = day?.session === day?.today ? ctMinutes(day.now) : open
    const nextHalf = Math.max(open + 5, Math.ceil((now + 1) / 30) * 30)
    start = Math.min(closeOutMin - 15, nextHalf)
  }
  const end = Math.min(closeOutMin, start + 60)
  const shift = zoneShiftMin(day?.calendar?.openAt ?? Date.now())
  return { start: hhmm(start + shift), end: hhmm(Math.max(start + 5, end) + shift) }
}

export function PlanTradeModal({
  day,
  symbols = [],
  defaultSymbol = '',
  initialStartMin = null,
  onSchedule,
  onSaveDraft,
  onClose,
}) {
  const [v, setV] = useState(() => ({
    symbol: symbols.includes(defaultSymbol) ? defaultSymbol : (symbols[0] ?? ''),
    title: '',
    thesis: '',
    entryPrice: '',
    stopPrice: '',
    goalPrice: '',
  }))
  const [other, setOther] = useState('')
  const [win, setWin] = useState(() => defaultPlanWindow(day, initialStartMin))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const firstInputRef = useRef(null)

  useEffect(() => {
    firstInputRef.current?.focus?.()
  }, [])

  const riskCents = day?.risk?.riskPerTradeCents ?? 10_000
  const entry = v.entryPrice === '' ? null : Number(v.entryPrice)
  const stop = v.stopPrice === '' ? null : Number(v.stopPrice)
  const goal = v.goalPrice === '' ? null : Number(v.goalPrice)

  const sizing = useMemo(
    () => (entry != null && stop != null ? sizeLong({ entry, stop, goal, riskCents }) : null),
    [entry, stop, goal, riskCents],
  )
  const rMultiple = sizing?.ok && sizing.riskCents > 0 && sizing.rewardCents != null
    ? (sizing.rewardCents / sizing.riskCents).toFixed(1)
    : null
  const warning = sizing?.ok ? placeWarning(day, sizing.riskCents) : null

  const canSchedule = Boolean(day?.calendar && day.session >= day.today && win.start && win.end && (!sizing || sizing.ok))
  const resolvedSymbol = v.symbol === OTHER ? other.trim().toUpperCase() : (v.symbol || symbols[0] || '')

  async function submitSchedule(e) {
    e.preventDefault()
    if (!resolvedSymbol) { setError('Pick a ticker.'); return }
    if (sizing && !sizing.ok) { setError(sizing.sentence); return }
    const windowStartAt = ctTimeToIso(day, win.start)
    const windowEndAt = ctTimeToIso(day, win.end)
    if (!windowStartAt || !windowEndAt) { setError('Pick a start and end time.'); return }
    setBusy(true); setError(null)
    try {
      await onSchedule(blankToNull({
        ...v,
        symbol: resolvedSymbol,
        custom: true,
        state: 'planned',
        session: day?.session,
        windowStartAt,
        windowEndAt,
      }))
      onClose()
    } catch (err) {
      setError(err?.message ?? 'Could not schedule this trade.')
    } finally {
      setBusy(false)
    }
  }

  async function submitDraft() {
    if (!resolvedSymbol) { setError('Pick a ticker.'); return }
    setBusy(true); setError(null)
    try {
      await onSaveDraft(blankToNull({
        ...v,
        symbol: resolvedSymbol,
        custom: true,
        state: 'unscheduled',
        session: day?.session,
      }))
      onClose()
    } catch (err) {
      setError(err?.message ?? 'Could not save this draft.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-sheet" role="dialog" aria-modal="true" aria-labelledby="plan-trade-title">
        <div className="modal-head">
          <h2 id="plan-trade-title">Plan trade{day?.session ? ` · ${longDate(day.session)}` : ''}</h2>
          <button type="button" className="btn ghost small" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <form className="plan-modal-form" onSubmit={submitSchedule}>
          <div className="tray-form-row">
            <label>
              Ticker
              <select ref={firstInputRef} value={v.symbol} onChange={(e) => setV({ ...v, symbol: e.target.value })} aria-label="Ticker">
                {symbols.map((s) => <option key={s} value={s}>{s}</option>)}
                <option value={OTHER}>Other…</option>
              </select>
            </label>
            {v.symbol === OTHER && (
              <label>
                Symbol
                <input value={other} maxLength={8} required placeholder="COIN" onChange={(e) => setOther(e.target.value.toUpperCase())} />
              </label>
            )}
            <label className="grow">
              Title <span className="muted">(optional)</span>
              <input maxLength={80} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="Morning breakout" />
            </label>
          </div>

          <div className="tray-form-row plan-levels-row">
            <label>
              Entry
              <input inputMode="decimal" aria-label="Entry" value={v.entryPrice} onChange={(e) => setV({ ...v, entryPrice: e.target.value })} placeholder="$" />
            </label>
            <label>
              Stop
              <input inputMode="decimal" aria-label="Stop" value={v.stopPrice} onChange={(e) => setV({ ...v, stopPrice: e.target.value })} placeholder="$" />
            </label>
            <label>
              Target
              <input inputMode="decimal" aria-label="Target" value={v.goalPrice} onChange={(e) => setV({ ...v, goalPrice: e.target.value })} placeholder="$" />
            </label>
          </div>

          {sizing && (
            <p className={`plan-sizing-preview${sizing.ok ? '' : ' error'}`} role="status">
              {sizing.ok
                ? `${sizing.qty} sh · Risk ${dollars(sizing.riskCents)}${sizing.rewardCents != null ? ` → +${dollars(sizing.rewardCents)}` : ''}${rMultiple ? ` (${rMultiple}R)` : ''}`
                : sizing.sentence}
            </p>
          )}
          {warning && <p className="budget-warn small" role="note">{warning}</p>}

          <div className="tray-form-row plan-window-row">
            <label>
              From
              <input type="time" step={300} aria-label="From" value={win.start} onChange={(e) => setWin({ ...win, start: e.target.value })} />
            </label>
            <label>
              To
              <input type="time" step={300} aria-label="To" value={win.end} onChange={(e) => setWin({ ...win, end: e.target.value })} />
            </label>
            <span className="muted tiny plan-tz">{zoneLabel()} · Risk limit {dollars(riskCents)}/trade</span>
          </div>

          <label>
            Note <span className="muted">(optional)</span>
            <textarea rows={2} maxLength={500} value={v.thesis} onChange={(e) => setV({ ...v, thesis: e.target.value })} placeholder="What confirms this setup?" />
          </label>

          {error && <p className="form-error" role="alert">{error}</p>}

          <div className="plan-modal-actions">
            <button type="button" className="btn ghost small" onClick={onClose}>Cancel</button>
            <button type="button" className="btn outline small" disabled={busy} onClick={submitDraft}>Save draft</button>
            <button type="submit" className="btn primary small" disabled={busy || !canSchedule}>Schedule</button>
          </div>
        </form>
      </div>
    </div>
  )
}
