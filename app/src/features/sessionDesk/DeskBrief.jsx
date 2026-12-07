import JournalForm from './JournalForm'
import { buildMessageLog } from './messageLog.js'

export default function DeskBrief({ snapshot, gates, busy, onStep, onStandDown, onReview, onTrade }) {
  const locked = snapshot.lifecycleState !== 'PRE_MARKET_LOCK'
  const stoodDown = snapshot.lifecycleState === 'STAND_DOWN'
  const reviewed = snapshot.lifecycleState === 'AUDITED'
  const cards = buildMessageLog(snapshot, gates)
  return (
    <div className="desk-log">
      {cards.map(card => (
        <article key={card.id} className="desk-message">
          <header className="desk-message-head">
            <p className="desk-message-kind">{card.kind}</p>
            <p className="desk-message-when">{card.when}</p>
          </header>
          {card.paragraphs.map(paragraph => (
            <p key={paragraph} className="desk-message-body">{paragraph}</p>
          ))}
          {card.footer && <p className="desk-provenance">{card.footer}</p>}
        </article>
      ))}
      <div className="desk-actions">
        {locked && !reviewed && <button type="button" className="tl-btn" disabled={busy} onClick={onStep}>Step bar</button>}
        {locked && !stoodDown && !reviewed && <button type="button" className="tl-btn tl-btn--quiet" disabled={busy} onClick={onStandDown}>Stand down</button>}
        {locked && !reviewed && <button type="button" className="tl-btn tl-btn--secondary" disabled={busy} onClick={onReview}>Mark session reviewed</button>}
      </div>
      <JournalForm snapshot={snapshot} busy={busy} onSubmit={onTrade} />
    </div>
  )
}
