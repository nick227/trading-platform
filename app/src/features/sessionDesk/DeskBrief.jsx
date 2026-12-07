import JournalForm from './JournalForm'

const LINES = [
  ['sit', 'Where we sit'],
  ['plan', 'The plan'],
  ['call', 'The call'],
  ['guardrails', 'Limits']
]

export default function DeskBrief({ note, lines, snapshot, busy, onLock, onStep, onStandDown, onReview, onTrade }) {
  const locked = snapshot.lifecycleState !== 'PRE_MARKET_LOCK'
  const stoodDown = snapshot.lifecycleState === 'STAND_DOWN'
  const reviewed = snapshot.lifecycleState === 'AUDITED'
  return (
    <article className="desk-brief">
      {LINES.map(([key, label]) => (
        <div key={key}>
          <p className="desk-kicker">{label}</p>
          <p className={key === 'call' ? 'desk-call' : key === 'guardrails' ? 'desk-guard' : undefined}>{note[key]}</p>
        </div>
      ))}
      <p className="desk-provenance">{note.provenance}</p>
      {lines.length > 0 && (
        <div>
          <p className="desk-kicker">Day helper</p>
          {lines.map(line => <p key={line.id} className="desk-call">{line.text}</p>)}
        </div>
      )}
      <div className="desk-actions">
        {!locked && <button type="button" className="tl-btn tl-btn--primary" disabled={busy} onClick={onLock}>Lock plan</button>}
        {locked && !reviewed && <button type="button" className="tl-btn" disabled={busy} onClick={onStep}>Step bar</button>}
        {locked && !stoodDown && !reviewed && <button type="button" className="tl-btn tl-btn--quiet" disabled={busy} onClick={onStandDown}>Stand down</button>}
        {locked && !reviewed && <button type="button" className="tl-btn tl-btn--secondary" disabled={busy} onClick={onReview}>Mark session reviewed</button>}
      </div>
      <JournalForm snapshot={snapshot} busy={busy} onSubmit={onTrade} />
    </article>
  )
}
