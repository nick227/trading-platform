// "Your trade" (B3): copy the order to your broker, then tell TradeLoom what really happened. The fills you
// record make the day's P&L, trade count, loss limit, losing streak and step-back true.
import { useEffect, useState } from 'react'
import { orderTicket, positionOf, money, price as px } from '../../../server/src/v2/explain.js'
import { CopyButton } from './alerts.jsx'
import { useAction } from './actionsUi.jsx'
import { chaseCheck } from './phase.js'

export const WIDEN_PAUSE_S = 10

const CHECK_INS = [['followed', 'Yes'], ['late', 'Entered late'], ['moved_stop', 'Moved my stop'], ['other', 'Other']]
const cleanPrice = (v) => v.replace(/[^0-9.]/g, '')

function FillForm({ label, button, defaultPrice, defaultQty, qtyEditable, onSubmit, busy }) {
  const [priceText, setPrice] = useState(defaultPrice != null ? Number(defaultPrice).toFixed(2) : '')
  const [qtyText, setQty] = useState(defaultQty != null ? String(defaultQty) : '')
  const ok = Number(priceText) > 0 && Number(qtyText) > 0
  return (
    <form className="fill-form" onSubmit={(e) => { e.preventDefault(); if (ok) onSubmit({ price: Number(priceText), qty: Number(qtyText) }) }}>
      <label><span>{label}</span><input inputMode="decimal" aria-label={label} value={priceText} onChange={(e) => setPrice(cleanPrice(e.target.value))} /></label>
      <label><span>Shares</span><input inputMode="numeric" aria-label="Shares" value={qtyText} disabled={!qtyEditable} onChange={(e) => setQty(e.target.value.replace(/[^0-9]/g, ''))} /></label>
      <button type="submit" className="btn outline small" disabled={busy || !ok}>{button}</button>
    </form>
  )
}

/**
 * Move the get-out while holding. Tightening (and Break-even) applies at once. Widening shows the new dollar loss
 * and a calm 10-second pause before Confirm unlocks; the server still refuses anything over today's loss budget.
 */
function MoveStop({ event, pos, stop, actions }) {
  const { busy, error, run } = useAction()
  const [text, setText] = useState('')
  const [pending, setPending] = useState(null) // { stop, lossCents }
  const [left, setLeft] = useState(0)
  useEffect(() => {
    if (!pending || left <= 0) return undefined
    const t = setTimeout(() => setLeft((n) => n - 1), 1000)
    return () => clearTimeout(t)
  }, [pending, left])
  const lossAt = (v) => Math.max(0, Math.round((pos.buy - v) * pos.qty * 100))
  const submit = (v) => {
    if (!(v > 0) || v === Number(stop)) return
    if (v < Number(stop)) { setPending({ stop: v, lossCents: lossAt(v) }); setLeft(WIDEN_PAUSE_S); return }
    run(async () => { await actions.moveStop(event.id, { stopPrice: v }); setText('') })
  }
  if (pending) {
    return (
      <div className="widen-pause" role="alertdialog" aria-label="Widen the get-out?">
        <p>Widening your get-out to <strong>{px(pending.stop)}</strong> puts <strong>{money(pending.lossCents)}</strong> at stake (now {money(lossAt(Number(stop)))}).</p>
        <p className="muted small">{left > 0 ? `Take a breath. Confirm unlocks in ${left}s.` : 'Still want to widen it?'}</p>
        <div className="row-actions">
          <button type="button" className="btn ghost small" onClick={() => setPending(null)}>Keep {px(stop)}</button>
          <button type="button" className="btn outline small" disabled={left > 0 || busy}
            onClick={() => run(async () => { await actions.moveStop(event.id, { stopPrice: pending.stop, confirmWiden: true }); setPending(null); setText('') })}>Widen to {px(pending.stop)}</button>
        </div>
        {error && <p className="error small" role="alert">{error}</p>}
      </div>
    )
  }
  const even = Math.round(pos.buy * 100) / 100
  return (
    <form className="move-stop" onSubmit={(e) => { e.preventDefault(); submit(Number(text)) }}>
      <label><span>Move get-out to</span><input inputMode="decimal" aria-label="Move get-out to" value={text} placeholder={Number(stop).toFixed(2)} onChange={(e) => setText(cleanPrice(e.target.value))} /></label>
      <button type="submit" className="btn outline small" disabled={busy || !(Number(text) > 0)}>Move</button>
      {Number(stop) < even && <button type="button" className="btn ghost small" disabled={busy} onClick={() => submit(even)}>Break-even {px(even)}</button>}
      {error && <p className="error small" role="alert">{error}</p>}
    </form>
  )
}

export function TradeSection({ event, input, day, actions, flash }) {
  const { busy, error, run } = useAction()
  if (!event || event.kind !== 'trade') return null
  const today = day?.session === day?.today
  const pos = positionOf(event.fills ?? [], Number(input.entry), Number(input.riskStop ?? input.stop))
  const ticket = orderTicket(input)
  const canBuy = today && !pos && ['planned', 'watching', 'done'].includes(event.state)
  const livePrice = input.live?.state === 'LIVE' ? input.live.price : null
  const undo = (event.fills ?? []).length > 0 && today && (
    <button type="button" className="btn ghost small" disabled={busy} onClick={() => run(() => actions.undoFill(event.id))}>Undo last entry</button>
  )
  if (!canBuy && !pos) return null
  return (
    <section id="sheet-trade" className={`card trade-card${flash === 'trade' ? ' flash' : ''}`} aria-label="Your trade">
      <h3>Your trade</h3>
      {canBuy && (
        <>
          {ticket && livePrice != null && (() => {
            const chase = chaseCheck({ entry: input.entry, stop: input.stop, goal: input.goal, livePrice })
            return chase ? <p className="chase-line" role="note">{chase.text}</p> : null
          })()}
          {ticket && (
            <div className="ticket">
              <pre>{ticket.text}</pre>
              <CopyButton text={ticket.text} label="Copy order" />
            </div>
          )}
          <p className="muted small">TradeLoom doesn’t place orders. After you buy at your broker, record it here so your budget, trade count and limits stay true.</p>
          <FillForm label="I got in at" button="Record buy" defaultPrice={input.entry} defaultQty={event.current?.sizedQty} qtyEditable busy={busy}
            onSubmit={(b) => run(() => actions.fill(event.id, { side: 'buy', ...b }))} />
        </>
      )}
      {pos && pos.sell == null && (
        <>
          <p><strong>Holding {pos.qty} shares at {px(pos.buy)}</strong>{livePrice != null && <> · now {money(Math.round((livePrice - pos.buy) * pos.qty * 100), { signed: true })}</>}</p>
          <p className="muted small">Your get-out is {px(input.stop)} and the goal is {px(input.goal)}. You’ll get an alert at either, and at close-out.</p>
          {today && <MoveStop event={event} pos={pos} stop={input.stop} actions={actions} />}
          <FillForm label="I got out at" button="Record sale" defaultPrice={livePrice} defaultQty={pos.qty} qtyEditable={false} busy={busy}
            onSubmit={(b) => run(() => actions.fill(event.id, { side: 'sell', ...b }))} />
          {undo}
        </>
      )}
      {pos && pos.sell != null && (
        <>
          <p><strong className={pos.pnlCents >= 0 ? 'up' : 'down'}>{pos.pnlCents >= 0 ? 'Made' : 'Lost'} {money(pos.pnlCents, { signed: true })}</strong>
            {' '}· bought {px(pos.buy)}, sold {px(pos.sell)}{pos.r != null ? ` · ${pos.r >= 0 ? '+' : '−'}${Math.abs(pos.r).toFixed(1)}R` : ''}</p>
          {event.checkIn
            ? <p className="muted small">Check-in: {CHECK_INS.find(([k]) => k === event.checkIn)?.[1] === 'Yes' ? 'followed the plan' : CHECK_INS.find(([k]) => k === event.checkIn)?.[1]}</p>
            : (
              <div className="check-in" role="group" aria-label="Was the plan followed?">
                <span>Was the plan followed?</span>
                {CHECK_INS.map(([k, label]) => <button key={k} type="button" className="btn outline small" disabled={busy} onClick={() => run(() => actions.checkIn(event.id, k))}>{label}</button>)}
              </div>
            )}
          {pos.pnlCents < 0 && day?.risk?.cooldownUntil && Date.parse(day.risk.cooldownUntil) > Date.parse(day.now) && (
            <p className="muted small">Take ten minutes. New watching opens at {new Date(day.risk.cooldownUntil).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' })} CT.</p>
          )}
          {undo}
        </>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
    </section>
  )
}
