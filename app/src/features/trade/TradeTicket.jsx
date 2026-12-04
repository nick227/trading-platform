import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { post } from '../../api/client'
import { money } from '../../ui/format'
import { orderSpend } from '../assets/tradeDraft'
import { SharesField, SideChoice } from '../assets/tradeFields'
import { PendingValue } from '../assets/PendingValue'

const INSTRUCTIONS = [
  ['immediate', 'Market order'],
  ['target', 'Target price'],
  ['conditional', 'Conditional']
]

function orderCaption(instruction, side) {
  const checked = 'Only eligible session openings are sampled. Confirmation waits for verified daily data after the session closes; intraday crossings do not trigger a fill.'
  if (instruction === 'immediate') {
    return `Submitted now for the next eligible session opening. The order expires if that session has no eligible observation by the following opening. ${checked}`
  }
  if (instruction === 'target') {
    return side === 'BUY'
      ? `Buys at an eligible opening at or below this price. Stays pending until filled or cancelled. ${checked}`
      : `Sells at an eligible opening at or above this price. Stays pending until filled or cancelled. ${checked}`
  }
  return side === 'BUY'
    ? `Triggers at an eligible opening at or above this price and fills at that opening price. ${checked}`
    : `Triggers at an eligible opening at or below this price and fills at that opening price. ${checked}`

}

function requestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return [...bytes].map(value => value.toString(16).padStart(2, '0')).join('')
}

export default function TradeTicket({ symbol, price, cash, cashPending, portfolioId }) {
  const navigate = useNavigate()
  const [side, setSide] = useState('BUY')
  const [instruction, setInstruction] = useState('immediate')
  const [quantity, setQuantity] = useState('')
  const [level, setLevel] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [idempotency] = useState(requestId)
  const trigger = instruction === 'immediate' ? price : Number(level)
  const spend = orderSpend(quantity, trigger)
  const after = spend == null || cash == null ? null : side === 'BUY' ? cash - spend : cash + spend
  const ready = Number(quantity) > 0 && Number(trigger) > 0 && Boolean(portfolioId)
  const verb = side === 'BUY' ? 'buy' : 'sell'

  const submit = async () => {
    if (!ready || busy) return
    setBusy(true)
    setError('')
    try {
      await post('/executions', {
        portfolioId,
        ticker: symbol,
        direction: side.toLowerCase(),
        quantity: Number(quantity),
        price: Number(trigger),
        requestId: idempotency,
        instruction
      })
      navigate('/portfolio#activity')
    } catch (err) {
      setError(err.serverMessage || err.message || 'The paper order could not be placed.')
      setBusy(false)
    }
  }

  return (
    <>
      <section className="tl-tx-ledger" aria-label="Available cash">
        <div>
          <span>Available cash</span>
          {cashPending ? <PendingValue width={120} /> : <strong>{money(cash)}</strong>}
        </div>
        <div>
          <span>Estimated after fill</span>
          <strong>{after == null ? '—' : money(after)}</strong>
        </div>
      </section>
      <section className="tl-tx-ticket" aria-label="Buy or sell">
        <div className="tl-segment" role="group" aria-label="Order kind">
          {INSTRUCTIONS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={instruction === id} onClick={() => setInstruction(id)}>{label}</button>
          ))}
        </div>
        <SideChoice side={side} onChange={setSide} />
        <SharesField id={`trade-shares-${symbol}`} value={quantity} onChange={setQuantity} />
        {instruction !== 'immediate' && (
          <label className="tl-trade-field" htmlFor={`trade-price-${symbol}`}>
            {instruction === 'target' ? 'Target price' : 'Trigger price'}
            <input id={`trade-price-${symbol}`} className="tl-input" type="number" min="0" step="0.01" value={level} onChange={event => setLevel(event.target.value)} />
          </label>
        )}
        <p className="tl-tx-spend">
          <span>{side === 'BUY' ? 'Estimated spend' : 'Estimated proceeds'}</span>
          <strong>{spend == null ? '—' : money(spend)}</strong>
        </p>
        <p className="tl-tx-caption">{orderCaption(instruction, side)}</p>
        {error && <p role="alert">{error}</p>}
        <button type="button" className={`tl-btn tl-tx-review ${side === 'BUY' ? 'tl-btn--positive' : 'tl-btn--danger-solid'}`} disabled={!ready || busy} onClick={submit}>
          {busy ? 'Placing…' : `Place ${verb}`}
        </button>
      </section>
    </>
  )
}
