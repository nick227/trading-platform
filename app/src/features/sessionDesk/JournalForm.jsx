import { useState } from 'react'
import { VIOLATION_LABEL } from './copy.js'
import { ledgerLine, realizedUsd, riskPerContract, suggestedContracts } from './dollarRisk.js'

export default function JournalForm({ snapshot, busy, onSubmit, riskBudgetUsd = null }) {
  const defaultSize = suggestedContracts(
    riskBudgetUsd,
    riskPerContract(snapshot.symbol, snapshot.chart)
  ) ?? 1
  const [direction, setDirection] = useState('LONG')
  const [entryPrice, setEntry] = useState('')
  const [stopPrice, setStop] = useState('')
  const [targetPrice, setTarget] = useState('')
  const [contractSize, setSize] = useState(String(defaultSize))
  const [exitPrice, setExit] = useState('')
  const [realizedR, setR] = useState('')
  const [outcomeCategory, setOutcome] = useState('PROCESS_LOSS')
  const [violationTag, setTag] = useState('EARLY_ANTICIPATION')
  const closed = snapshot.lifecycleState === 'STAND_DOWN' || snapshot.lifecycleState === 'AUDITED' || snapshot.lifecycleState === 'PRE_MARKET_LOCK'
  if (closed || (!snapshot.openTrade && !snapshot.fourGates.qualified)) return null
  const open = snapshot.openTrade
  if (!open) {
    return (
      <form onSubmit={event => {
        event.preventDefault()
        onSubmit({ direction, entryPrice, stopPrice, targetPrice, contractSize: Number(contractSize) || 1 })
      }}
      >
        <h3 className="tl-section-title">Log a trade</h3>
        <p className="tl-help">Process metric stays in R. Dollar P&amp;L is display-only and does not touch Portfolio cash.</p>
        <label className="tl-field"><span className="tl-label">Direction</span>
          <select className="tl-input" value={direction} onChange={event => setDirection(event.target.value)}>
            <option value="LONG">Long</option>
            <option value="SHORT">Short</option>
          </select>
        </label>
        <label className="tl-field"><span className="tl-label">Entry</span><input className="tl-input" value={entryPrice} onChange={event => setEntry(event.target.value)} required /></label>
        <label className="tl-field"><span className="tl-label">Stop</span><input className="tl-input" value={stopPrice} onChange={event => setStop(event.target.value)} required /></label>
        <label className="tl-field"><span className="tl-label">Target</span><input className="tl-input" value={targetPrice} onChange={event => setTarget(event.target.value)} required /></label>
        <label className="tl-field"><span className="tl-label">Contracts</span><input className="tl-input" type="number" min="1" step="1" value={contractSize} onChange={event => setSize(event.target.value)} required /></label>
        <button className="tl-btn tl-btn--primary" type="submit" disabled={busy}>Log the trade</button>
      </form>
    )
  }
  const size = open.contractSize ?? Number(contractSize) || 1
  const usd = realizedUsd(snapshot.symbol, open.direction, open.entryPrice, exitPrice, size)
  const preview = ledgerLine(usd, realizedR)
  return (
    <form onSubmit={event => {
      event.preventDefault()
      onSubmit({ tradeId: open.id, exitPrice, realizedR, outcomeCategory, violationTag })
    }}
    >
      <h3 className="tl-section-title">Close the trade</h3>
      <p className="tl-help">
        {open.direction === 'SHORT' ? 'Short' : 'Long'} from {open.entryPrice} · {size} ct.
        Result is stored in R; dollar line is display-only.
      </p>
      <label className="tl-field"><span className="tl-label">Exit</span><input className="tl-input" value={exitPrice} onChange={event => setExit(event.target.value)} required /></label>
      <label className="tl-field"><span className="tl-label">Result in R</span><input className="tl-input" value={realizedR} onChange={event => setR(event.target.value)} required /></label>
      {preview ? <p className="desk-ledger-preview" aria-live="polite">{preview}</p> : null}
      <label className="tl-field"><span className="tl-label">How to record it</span>
        <select className="tl-input" value={outcomeCategory} onChange={event => setOutcome(event.target.value)}>
          <option value="PROCESS_WIN" disabled={!snapshot.fourGates.qualified}>Process win</option>
          <option value="PROCESS_LOSS">Process loss</option>
          <option value="RULE_VIOLATION">Rule violation</option>
        </select>
      </label>
      {outcomeCategory === 'RULE_VIOLATION' && (
        <label className="tl-field"><span className="tl-label">What was broken</span>
          <select className="tl-input" value={violationTag} onChange={event => setTag(event.target.value)}>
            {Object.entries(VIOLATION_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      )}
      <button className="tl-btn tl-btn--primary" type="submit" disabled={busy}>Close the trade</button>
    </form>
  )
}
