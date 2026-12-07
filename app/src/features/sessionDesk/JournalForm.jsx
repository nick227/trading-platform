import { useState } from 'react'

export default function JournalForm({ snapshot, busy, onSubmit }) {
  const [direction, setDirection] = useState('LONG')
  const [entryPrice, setEntry] = useState('')
  const [stopPrice, setStop] = useState('')
  const [targetPrice, setTarget] = useState('')
  const [exitPrice, setExit] = useState('')
  const [realizedR, setR] = useState('')
  const [outcomeCategory, setOutcome] = useState('PROCESS_LOSS')
  const [violationTag, setTag] = useState('EARLY_ANTICIPATION')
  const closed = snapshot.lifecycleState === 'STAND_DOWN' || snapshot.lifecycleState === 'AUDITED' || snapshot.lifecycleState === 'PRE_MARKET_LOCK'
  if (closed) return null
  const open = snapshot.openTrade
  if (!open) {
    return (
      <form className="desk-form" onSubmit={event => { event.preventDefault(); onSubmit({ direction, entryPrice, stopPrice, targetPrice }) }}>
        <h2 className="tl-section-title">Journal trade</h2>
        <label>Direction
          <select value={direction} onChange={event => setDirection(event.target.value)}>
            <option value="LONG">Long</option>
            <option value="SHORT">Short</option>
          </select>
        </label>
        <label>Entry<input value={entryPrice} onChange={event => setEntry(event.target.value)} required /></label>
        <label>Stop<input value={stopPrice} onChange={event => setStop(event.target.value)} required /></label>
        <label>Target<input value={targetPrice} onChange={event => setTarget(event.target.value)} required /></label>
        <button className="tl-btn tl-btn--primary" type="submit" disabled={busy}>Log entry</button>
      </form>
    )
  }
  return (
    <form className="desk-form" onSubmit={event => { event.preventDefault(); onSubmit({ tradeId: open.id, exitPrice, realizedR, outcomeCategory, violationTag }) }}>
      <h2 className="tl-section-title">Close journal trade</h2>
      <p>{open.direction} from {open.entryPrice}. Result is in R. Dollar drawdown is not applied.</p>
      <label>Exit<input value={exitPrice} onChange={event => setExit(event.target.value)} required /></label>
      <label>Realized R<input value={realizedR} onChange={event => setR(event.target.value)} required /></label>
      <label>Outcome
        <select value={outcomeCategory} onChange={event => setOutcome(event.target.value)}>
          <option value="PROCESS_WIN" disabled={!snapshot.fourGates.qualified}>Process win</option>
          <option value="PROCESS_LOSS">Process loss</option>
          <option value="RULE_VIOLATION">Rule violation</option>
        </select>
      </label>
      {outcomeCategory === 'RULE_VIOLATION' && (
        <label>Tag
          <select value={violationTag} onChange={event => setTag(event.target.value)}>
            <option value="EARLY_ANTICIPATION">Early anticipation</option>
            <option value="LOW_VOLUME">Low volume</option>
            <option value="POST_CUTOFF">After cutoff</option>
            <option value="MOVED_STOP">Moved stop</option>
            <option value="OVERSIZED">Oversized</option>
          </select>
        </label>
      )}
      <button className="tl-btn tl-btn--primary" type="submit" disabled={busy}>Close trade</button>
    </form>
  )
}
