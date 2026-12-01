import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { money } from '../../ui/format'
import { readyToReview, tradeDraft } from './tradeDraft'
import { SharesField, SideChoice } from './tradeFields'
import './stocks.css'

export default function ScheduleTrade({ symbol, name, price }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [side, setSide] = useState('BUY')
  const [quantity, setQuantity] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const when = date && time ? new Date(`${date}T${time}:00`).toISOString() : ''
  const verb = side === 'BUY' ? 'buy' : 'sell'
  const ready = readyToReview({ quantity, price, when })

  const review = () => {
    if (!ready) return
    navigate('/orders/confirm', { state: { order: tradeDraft({ symbol, name, price, side, quantity, when }) } })
  }

  return (
    <section className={`tl-trade${open ? ' is-open' : ''}`} aria-label="Schedule" data-testid="schedule-trade">
      <label className="tl-schedule-check">
        <input type="checkbox" checked={open} onChange={event => setOpen(event.target.checked)} />
        Schedule
      </label>
      {open && (
        <>
          <p>Choose a later time. Nothing is sent until you review it.</p>
          <SideChoice side={side} onChange={setSide} />
          <SharesField id={`schedule-shares-${symbol}`} value={quantity} onChange={setQuantity} />
          <div className="tl-trade-when">
            <label className="tl-trade-field" htmlFor={`schedule-date-${symbol}`}>
              Date
              <input id={`schedule-date-${symbol}`} className="tl-input" type="date" value={date} onChange={event => setDate(event.target.value)} />
            </label>
            <label className="tl-trade-field" htmlFor={`schedule-time-${symbol}`}>
              Time
              <input id={`schedule-time-${symbol}`} className="tl-input" type="time" value={time} onChange={event => setTime(event.target.value)} />
            </label>
          </div>
          <p className="tl-trade-note">Latest price {money(price)}</p>
          <button type="button" className="tl-btn tl-btn--primary" disabled={!ready} onClick={review}>
            Review scheduled {verb}
          </button>
        </>
      )}
    </section>
  )
}
