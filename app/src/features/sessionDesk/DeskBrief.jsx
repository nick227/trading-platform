import JournalForm from './JournalForm'
import { buildMessageLog } from './messageLog.js'
import { DEFAULT_PLAYBOOK } from './playbooks.js'

export default function DeskBrief({
  snapshot,
  gates,
  busy,
  onStep,
  onStandDown,
  onReview,
  onTrade,
  playbookId = DEFAULT_PLAYBOOK
}) {
  const locked = snapshot.lifecycleState !== 'PRE_MARKET_LOCK'
  const stoodDown = snapshot.lifecycleState === 'STAND_DOWN'
  const reviewed = snapshot.lifecycleState === 'AUDITED'
  const cards = buildMessageLog(snapshot, gates, playbookId)
  return (
    <div className="desk-log">
      {cards.map(card => (
        <article key={card.id} className="desk-message">
          <header className="desk-message-head">
            <div className="desk-message-lead">
              <span className="desk-message-badge">{card.kind}</span>
              {card.title && <span className="desk-message-title">{card.title}</span>}
              {card.playbook && (
                <span className="desk-message-playbook">Active playbook · {card.playbook}</span>
              )}
            </div>
            <p className="desk-message-when">{card.when}</p>
          </header>
          <div className="desk-message-main">
            {card.paragraphs.map(paragraph => (
              <p key={paragraph} className="desk-message-body">{paragraph}</p>
            ))}
            {card.nextAction ? <p className="desk-next-action">{card.nextAction}</p> : null}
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
