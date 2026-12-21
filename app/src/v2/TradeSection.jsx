// "Your trade" (B3): copy the order to your broker, then tell TradeLoom what really happened. The fills you
// record make the day's P&L, trade count, loss limit, losing streak and step-back true.
import { useState } from 'react'
import { orderTicket, positionOf, money, price as px } from '../../../server/src/v2/explain.js'
import { CopyButton } from './alerts.jsx'
import { useAction } from './actionsUi.jsx'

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

export function TradeSection({ event, input, day, actions, flash }) {
  const { busy, error, run } = useAction()
  if (!event || event.kind !== 'trade') return null
  const today = day?.session === day?.today
  const pos = positionOf(event.fills ?? [], Number(input.entry), Number(input.stop))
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
