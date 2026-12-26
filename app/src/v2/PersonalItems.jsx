// Personal schedule items that need no Alpha Engine, AI or broker: a price alert and a reminder (Morning Plan).
// AddItemModal creates one; ItemScreen is its page in the right rail (what it is, its status, Remove).
import { useState } from 'react'
import { postV2, delV2 } from './api.js'
import { longDate, zoneLabel } from './format.js'
import { itemText } from './itemCopy.js'
import { sessionTimeToIso } from './PlanTradeModal.jsx'

export function ItemScreen({ event, day, onClose, onChanged }) {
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
            <div className="ts-actions"><button type="button" className="btn ghost" disabled={busy} onClick={remove}>Remove</button></div>
            {error && <p className="error small" role="alert">{error}</p>}
          </section>
        )}
      </div>
    </section>
  )
}

const nextFive = (day) => {
  const now = new Date(day?.now ?? Date.now())
  const ct = new Date(now.toLocaleString('en-US', { timeZone: 'America/Chicago' }))
  const m = Math.ceil((ct.getHours() * 60 + ct.getMinutes() + 1) / 5) * 5
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** "+ Add" → a price alert or a reminder on the shown day. A trade plan uses the existing trade composer. */
export function AddItemModal({ mode, day, symbols = [], defaultSymbol = null, initialTime = null, onClose, onCreated }) {
  const feedPrice = (s) => (day?.feed?.symbols ?? []).find((x) => x.symbol === s)?.lastPrice ?? null
  const first = defaultSymbol && symbols.includes(defaultSymbol) ? defaultSymbol : symbols[0] ?? ''
  const [symbol, setSymbol] = useState(first)
  const [direction, setDirection] = useState('above')
  const [level, setLevel] = useState(() => (feedPrice(first) != null ? Number(feedPrice(first)).toFixed(2) : ''))
  const [time, setTime] = useState(initialTime ?? (day?.session > day?.today ? '08:25' : nextFive(day)))
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const isAlert = mode === 'alert'

  async function submit(ev) {
    ev.preventDefault()
    setBusy(true); setError(null)
    try {
      if (isAlert) {
        await postV2('/v2/price-alerts', { symbol, price: Number(level), direction, session: day.session, title: note || null })
      } else {
        const at = sessionTimeToIso(day.session, time, day)
        if (!at) throw new Error('Pick a time.')
        await postV2('/v2/reminders', { at, title: note })
      }
      await onCreated?.()
      onClose()
    } catch (err) {
      setError(err?.message ?? 'Could not save it.')
    } finally { setBusy(false) }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-sheet item-modal" role="dialog" aria-modal="true" aria-labelledby="item-modal-title">
        <div className="modal-head">
          <h2 id="item-modal-title">{isAlert ? 'Price alert' : 'Reminder'} · {longDate(day.session)}</h2>
          <button type="button" className="btn ghost small" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <form className="plan-modal-form" onSubmit={submit}>
          {isAlert ? (
            <>
              <label>Stock
                <select value={symbol} onChange={(e) => { setSymbol(e.target.value); const p = feedPrice(e.target.value); if (p != null) setLevel(Number(p).toFixed(2)) }}>
                  {symbols.map((s) => <option key={s} value={s}>{s}</option>)}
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
            <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Saving…' : isAlert ? 'Set alert' : 'Set reminder'}</button>
            <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          </div>
        </form>
      </div>
    </div>
  )
}
