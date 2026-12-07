import JournalForm from './JournalForm'

export default function DeskBrief({ note, lines, snapshot, busy, onStep, onStandDown, onReview, onTrade }) {
  const locked = snapshot.lifecycleState !== 'PRE_MARKET_LOCK'
  const stoodDown = snapshot.lifecycleState === 'STAND_DOWN'
  const reviewed = snapshot.lifecycleState === 'AUDITED'
  return (
    <article className="desk-brief">
      <p className="desk-brief-summary">{note.summary}</p>
      <div className="desk-brief-status">
        <p className="desk-call">{note.status}</p>
        <p className="desk-guard">{note.guardrails}</p>
      </div>
      {lines.length > 0 && (
        <div className="desk-brief-helper">
          {lines.map(line => <p key={line.id} className="desk-helper-line">{line.text}</p>)}
        </div>
      )}
      <p className="desk-provenance">{note.provenance}</p>
      <div className="desk-actions">
        {locked && !reviewed && <button type="button" className="tl-btn" disabled={busy} onClick={onStep}>Step bar</button>}
        {locked && !stoodDown && !reviewed && <button type="button" className="tl-btn tl-btn--quiet" disabled={busy} onClick={onStandDown}>Stand down</button>}
        {locked && !reviewed && <button type="button" className="tl-btn tl-btn--secondary" disabled={busy} onClick={onReview}>Mark session reviewed</button>}
      </div>
      <JournalForm snapshot={snapshot} busy={busy} onSubmit={onTrade} />
    </article>
  )
}
