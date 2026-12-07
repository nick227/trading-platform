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
            <div className="desk-message-lead">
              <span className="desk-message-badge">{card.kind}</span>
              {card.title && <span className="desk-message-title">{card.title}</span>}
            </div>
            <p className="desk-message-when">{card.when}</p>
          </header>
          <div className="desk-message-main">
            {card.paragraphs.map(paragraph => (
              <p key={paragraph} className="desk-message-body">{paragraph}</p>
            ))}
            {card.sources?.length > 0 && (
              <section className="desk-sources" aria-label="Data sources">
                <h3 className="desk-sources-title">Data Sources</h3>
                {card.sources.map(source => (
                  <div key={source.label} className="desk-source">
                    <p className="desk-source-label">{source.label}</p>
                    <p className="desk-source-text">{source.text}</p>
                  </div>
                ))}
              </section>
            )}
            {card.rules?.length > 0 && (
              <dl className="desk-rule-strip">
                {card.rules.map(rule => (
                  <div key={rule.label} className="desk-rule">
                    <dt>{rule.label}</dt>
                    <dd>{rule.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {card.footer && <p className="desk-provenance">{card.footer}</p>}
          </div>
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
