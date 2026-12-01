import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { post } from '../../api/client'
import { money } from '../../ui/format'
import { orderSpend } from '../assets/tradeDraft'
import { SharesField, SideChoice } from '../assets/tradeFields'
import { PendingValue } from '../assets/PendingValue'

const INSTRUCTIONS = [
  ['immediate', 'Now'],
  ['target', 'Target price'],
  ['conditional', 'Conditional']
]

function orderCaption(instruction, side) {
  const checked = 'The latest completed session close is used, which can be up to five days old and is not the quote on this page. The paper simulation evaluates this after that close, with the browser closed.'
  if (instruction === 'immediate') {
    return 'Fills when the order is accepted, at the latest completed session close. That close can be up to five days old and is not the quote on this page.'
  }
  if (instruction === 'target') {
    return side === 'BUY'
      ? `Buys if that close is at or below this price. ${checked}`
      : `Sells if that close is at or above this price. ${checked}`
  }
  return side === 'BUY'
    ? `Buys if that close is at or above this price. ${checked}`
    : `Sells if that close is at or below this price. ${checked}`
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
          <span>After this order</span>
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
          <span>{side === 'BUY' ? 'Spend' : 'Proceeds'}</span>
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
