// Personal schedule items that need no Alpha Engine, AI or broker: a price alert and a reminder (Morning Plan).
// AddItemModal creates or edits one; ItemScreen is its page in the right rail (what it is, its status, Edit, Remove).
import { useEffect, useRef, useState } from 'react'
import { postV2, putV2, delV2 } from './api.js'
import { longDate, zoneLabel, ctMinutes } from './format.js'
import { zoneShiftMin } from '../../../server/src/v2/displayTime.js'
import { itemText } from './itemCopy.js'
import { sessionTimeToIso } from './PlanTradeModal.jsx'

export function ItemScreen({ event, day, symbols = [], onClose, onChanged }) {
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const t = itemText(event)
  if (!t) return null
  async function remove() {
    setBusy(true); setError(null)
    try { await delV2(`/v2/items/${event.id}`); await onChanged?.(); onClose?.() } catch (err) { setError(err?.message ?? 'Could not remove it.') } finally { setBusy(false) }
  }
  return (
    <section className="panel trade-screen compact" aria-label={`${t.type}: ${t.title}`}>
      <header className="ts-head">
        <div className="ts-head-bar">{onClose && <button type="button" className="btn ghost small ts-back" onClick={onClose}>← Back</button>}</div>
        <div className="ts-title">
          <span className="ts-step">{t.type} · {t.status}</span>
          <h2>{t.title}</h2>
          <span className="muted small">{day?.session ? longDate(day.session) : ''}</span>
        </div>
      </header>
      <div className="ts-body">
        <p className="ts-status">{t.detail}</p>
        {event.kind === 'alert' && event.title && <p className="ts-note">{event.title}</p>}
        {event.state === 'watching' && (
          <section className="ts-task">
            <div className="ts-actions">
              <button type="button" className="btn" disabled={busy} onClick={() => setEditing(true)}>Edit</button>
              <button type="button" className="btn ghost" disabled={busy} onClick={remove}>Remove</button>
            </div>
            {error && <p className="error small" role="alert">{error}</p>}
          </section>
        )}
      </div>
      {editing && day && (
        <AddItemModal mode={event.kind === 'alert' ? 'alert' : 'reminder'} day={day} symbols={symbols} editing={event}
          onClose={() => setEditing(false)} onCreated={onChanged} />
      )}
    </section>
  )
}

const nextFive = (day) => {
  const now = new Date(day?.now ?? Date.now())
  const ct = new Date(now.toLocaleString('en-US', { timeZone: 'America/Chicago' }))
  const m = Math.ceil((ct.getHours() * 60 + ct.getMinutes() + 1) / 5) * 5
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** An instant as "HH:MM" in the display zone (the reminder form's time field). */
function displayHhmm(at) {
  const m = ctMinutes(at) + zoneShiftMin(at)
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** "+ Add" → a price alert or a reminder on the shown day; `editing` = change an existing one before it fires. */
export function AddItemModal({ mode, day, symbols = [], defaultSymbol = null, initialTime = null, editing = null, onClose, onCreated }) {
  // A starting price: the last live trade, or (weekends, before the open) the previous close from the day plan.
  const feedPrice = (s) => (day?.feed?.symbols ?? []).find((x) => x.symbol === s)?.lastPrice
    ?? (day?.plan?.predictions ?? []).find((p) => p.symbol === s && p.staticLevels?.prevClose != null)?.staticLevels.prevClose ?? null
  const choices = editing?.symbol && !symbols.includes(editing.symbol) ? [editing.symbol, ...symbols] : symbols
  const first = editing?.symbol ?? (defaultSymbol && symbols.includes(defaultSymbol) ? defaultSymbol : symbols[0] ?? '')
  const [symbol, setSymbol] = useState(first)
  const [direction, setDirection] = useState(editing?.current?.side === 'below' ? 'below' : 'above')
  const [level, setLevel] = useState(() => (editing?.current?.entryPrice != null ? Number(editing.current.entryPrice).toFixed(2)
    : feedPrice(first) != null ? Number(feedPrice(first)).toFixed(2) : ''))
  const [time, setTime] = useState(() => (editing?.current?.windowStartAt ? displayHhmm(editing.current.windowStartAt)
    : initialTime ?? (day?.session > day?.today ? '08:25' : nextFive(day))))
  const [note, setNote] = useState(editing?.title ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const isAlert = mode === 'alert'
  // Focus goes into the dialog, and back to whatever opened it when it closes (not to the page's skip link).
  const opener = useRef(typeof document !== 'undefined' ? document.activeElement : null)
  const sheetRef = useRef(null)
  useEffect(() => { sheetRef.current?.querySelector('form select, form input')?.focus() }, [])
  useEffect(() => () => {
    try {
      const back = opener.current?.isConnected ? opener.current : document.querySelector('.new-idea[aria-haspopup="menu"]')
      back?.focus?.()
    } catch { /* gone */ }
  }, [])

  async function submit(ev) {
    ev.preventDefault()
    setBusy(true); setError(null)
    try {
      const session = editing?.session ?? day.session
      if (isAlert) {
        const body = { symbol, price: Number(level), direction, session, title: note || null }
        await (editing ? putV2(`/v2/items/${editing.id}`, body) : postV2('/v2/price-alerts', body))
      } else {
        const at = sessionTimeToIso(session, time, day)
        if (!at) throw new Error('Pick a time.')
        const body = { at, title: note, symbol: editing?.symbol ?? undefined }
        await (editing ? putV2(`/v2/items/${editing.id}`, body) : postV2('/v2/reminders', body))
      }
      await onCreated?.()
      onClose()
    } catch (err) {
      setError(err?.message ?? 'Could not save it.')
    } finally { setBusy(false) }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={sheetRef} className="modal-sheet item-modal" role="dialog" aria-modal="true" aria-labelledby="item-modal-title">
        <div className="modal-head">
          <h2 id="item-modal-title">{editing ? 'Edit ' : ''}{isAlert ? (editing ? 'price alert' : 'Price alert') : (editing ? 'reminder' : 'Reminder')} · {longDate(editing?.session ?? day.session)}</h2>
          <button type="button" className="btn ghost small" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <form className="plan-modal-form" onSubmit={submit}>
          {isAlert ? (
            <>
              <label>Stock
                <select value={symbol} onChange={(e) => { setSymbol(e.target.value); const p = feedPrice(e.target.value); if (p != null) setLevel(Number(p).toFixed(2)) }}>
                  {choices.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <div className="item-field"><span>When it trades</span>
                <div className="preset-row" role="group" aria-label="Direction">
                  <button type="button" className={`preset-chip${direction === 'above' ? ' on' : ''}`} aria-pressed={direction === 'above'} onClick={() => setDirection('above')}>At or above</button>
                  <button type="button" className={`preset-chip${direction === 'below' ? ' on' : ''}`} aria-pressed={direction === 'below'} onClick={() => setDirection('below')}>At or below</button>
                </div>
              </div>
              <label>Price
                <input type="number" inputMode="decimal" step="0.01" min="0.01" required value={level} onChange={(e) => setLevel(e.target.value)} />
              </label>
              <label>Note (optional)
                <input type="text" maxLength={80} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              <p className="muted small">We alert you once, on a live price, until the close.</p>
            </>
          ) : (
            <>
              <label>Time ({zoneLabel()})
                <input type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
              </label>
              <label>Remind me to
                <input type="text" required maxLength={80} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Check the jobs number" />
              </label>
            </>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="plan-modal-actions">
            <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save' : isAlert ? 'Set alert' : 'Set reminder'}</button>
            <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          </div>
        </form>
      </div>
    </div>
  )
}
