export function SideChoice({ side, onChange }) {
  return (
    <div className="tl-side" role="group" aria-label="Side">
      <button type="button" className="is-buy" aria-pressed={side === 'BUY'} onClick={() => onChange('BUY')}>Buy</button>
      <button type="button" className="is-sell" aria-pressed={side === 'SELL'} onClick={() => onChange('SELL')}>Sell</button>
    </div>
  )
}

export function SharesField({ id, value, onChange }) {
  return (
    <label className="tl-trade-field" htmlFor={id}>
      Shares
      <input id={id} className="tl-input" type="number" min="0" step="any" inputMode="decimal" value={value} onChange={event => onChange(event.target.value)} />
    </label>
  )
}
