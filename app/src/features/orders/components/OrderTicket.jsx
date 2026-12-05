import { useId, useState } from 'react'
import { calculateOrderPreview } from '../../../utils/orderPreview.js'

/** Pure paper entry form. Account loading, admission and lifecycle belong to PaperOrderTicket. */
export default function OrderTicket({ selectedStock, bankBalance, currentShares = 0, initialSide = 'buy', initialMode = 'immediate', supportedModes = ['immediate'], onSubmit }) {
  const id = useId()
  const [side, setSide] = useState(initialSide)
  const [mode, setMode] = useState(initialMode)
  const [quantity, setQuantity] = useState('')
  const numericQty = Number(quantity)
  const supported = supportedModes.includes(mode) && mode === 'immediate'
  const preview = calculateOrderPreview({ orderType: side.toUpperCase(), quantity, price: selectedStock.price, bankBalance, currentShares })
  const validQuantity = Number.isFinite(numericQty) && numericQty > 0 && /^\d+(\.\d{1,4})?$/.test(quantity)
  const valid = supported && validQuantity && Number.isFinite(preview?.totalValue) && preview?.canAfford
  return <form className="stack-md" onSubmit={event => { event.preventDefault(); if (valid) onSubmit({ side, mode, quantity: numericQty, preview }) }}>
    <label htmlFor={`${id}-side`}>Transaction</label>
    <select id={`${id}-side`} className="field-input" value={side} onChange={event => setSide(event.target.value)}>
      <option value="buy">Buy</option><option value="sell">Sell</option>
    </select>
    <label htmlFor={`${id}-mode`}>Paper transaction mode</label>
    <select id={`${id}-mode`} className="field-input" value={mode} onChange={event => setMode(event.target.value)}>
      <option value="immediate">Next-session market order</option>
      <option value="target_price" disabled>Target price — unavailable</option>
      <option value="conditional" disabled>Conditional — unavailable</option>
    </select>
    {!supported && <p role="alert">This paper transaction mode is not supported yet. Choose a next-session market order.</p>}
    <label htmlFor={`${id}-quantity`}>Number of shares</label>
    <input id={`${id}-quantity`} className="field-input" inputMode="decimal" type="number" min="0.0001" step="0.0001" value={quantity} onChange={event => setQuantity(event.target.value)} />
    <p>Available cash: ${bankBalance.toFixed(2)} · Sellable manual shares: {currentShares}</p>
    {validQuantity && <p>Estimated {side === 'buy' ? 'cost' : 'proceeds'}: ${preview?.totalValue?.toFixed(2) ?? '—'}</p>}
    {quantity && !validQuantity && <p role="alert">Enter a positive quantity with at most four decimal places.</p>}
    {validQuantity && !preview?.canAfford && <p role="alert">{side === 'buy' ? 'Insufficient available cash.' : 'Insufficient manually owned shares.'}</p>}
    <button className="btn btn-primary" type="submit" disabled={!valid}>Review {side === 'buy' ? 'buy' : 'sell'} order</button>
  </form>
}
