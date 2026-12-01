import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { money } from '../../ui/format'
import { orderSpend, readyToReview, tradeDraft } from '../assets/tradeDraft'
import { SharesField, SideChoice } from '../assets/tradeFields'
import { PendingValue } from '../assets/PendingValue'

export default function TradeTicket({ symbol, name, price, cash, cashPending }) {
  const navigate = useNavigate()
  const [side, setSide] = useState('BUY')
  const [quantity, setQuantity] = useState('')
  const [open, setOpen] = useState(false)
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const when = open ? (date && time ? new Date(`${date}T${time}:00`).toISOString() : '') : null
  const spend = orderSpend(quantity, price)
  const after = spend == null || cash == null ? null : side === 'BUY' ? cash - spend : cash + spend
  const verb = side === 'BUY' ? 'buy' : 'sell'
  const ready = readyToReview({ quantity, price, when })

  const review = () => {
    if (!ready) return
    navigate('/orders/confirm', {
      state: { order: tradeDraft({ symbol, name, price, side, quantity, when }) }
    })
  }

  return (
    <>
      <section className="tl-tx-ledger" aria-label="Bankroll">
        <div>
          <span>Bankroll</span>
          {cashPending ? <PendingValue width={120} /> : <strong>{money(cash)}</strong>}
        </div>
        <div>
          <span>After this order</span>
          <strong>{after == null ? '—' : money(after)}</strong>
        </div>
      </section>
      <section className="tl-tx-ticket" aria-label="Buy or sell">
        <SideChoice side={side} onChange={setSide} />
        <SharesField id={`trade-shares-${symbol}`} value={quantity} onChange={setQuantity} />
        <p className="tl-tx-spend">
          <span>{side === 'BUY' ? 'Spend' : 'Proceeds'}</span>
          <strong>{spend == null ? '—' : money(spend)}</strong>
        </p>
        <label className="tl-schedule-check">
          <input type="checkbox" checked={open} onChange={event => setOpen(event.target.checked)} />
          Schedule
        </label>
        {open && (
          <div className="tl-tx-when">
            <label className="tl-trade-field" htmlFor={`schedule-date-${symbol}`}>
              Date
              <input id={`schedule-date-${symbol}`} className="tl-input" type="date" value={date} onChange={event => setDate(event.target.value)} />
            </label>
            <label className="tl-trade-field" htmlFor={`schedule-time-${symbol}`}>
              Time
              <input id={`schedule-time-${symbol}`} className="tl-input" type="time" value={time} onChange={event => setTime(event.target.value)} />
            </label>
          </div>
        )}
        <p className="tl-tx-caption">{open ? 'Waits until this time, then fills at that day’s close.' : 'Fills at the daily close.'}</p>
        <button type="button" className={`tl-btn tl-tx-review ${side === 'BUY' ? 'tl-btn--positive' : 'tl-btn--danger-solid'}`} disabled={!ready} onClick={review}>
          {open ? `Review scheduled ${verb}` : `Review ${verb}`}
        </button>
      </section>
    </>
  )
}
