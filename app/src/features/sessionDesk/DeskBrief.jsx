import JournalForm from './JournalForm'
import LevelProse from './levelProse.jsx'
import { buildMessageLog } from './messageLog.js'

function planMarks(rules) {
  const zone = rules?.find(rule => rule.label === 'Entry zone')?.value
  const stop = rules?.find(rule => rule.label === 'Stop if wrong')?.value
  return { zone, stop }
}

export default function DeskBrief({ snapshot, gates, busy, onStep, onStandDown, onReview, onTrade }) {
  const locked = snapshot.lifecycleState !== 'PRE_MARKET_LOCK'
  const stoodDown = snapshot.lifecycleState === 'STAND_DOWN'
  const reviewed = snapshot.lifecycleState === 'AUDITED'
  const cards = buildMessageLog(snapshot, gates)
  return (
    <div className="desk-log">
      {cards.map(card => {
        const isPlan = card.kind === 'Morning Plan'
        const marks = isPlan ? planMarks(card.rules) : {}
        return (
          <article key={card.id} className={`desk-message${isPlan ? ' desk-message--plan' : ''}`}>
            <header className="desk-message-head">
              <div className="desk-message-lead">
                <span className="desk-message-badge">{card.kind}</span>
                {card.title && <span className="desk-message-title">{card.title}</span>}
              </div>
              <p className="desk-message-when">{card.when}</p>
            </header>
            <div className="desk-message-main">
              {card.paragraphs.map(paragraph => (
                <p key={paragraph} className="desk-message-body">
                  {isPlan ? <LevelProse text={paragraph} zone={marks.zone} stop={marks.stop} /> : paragraph}
                </p>
              ))}
              {card.sources?.length > 0 && (
                <dl className="desk-facts" aria-label="Supporting facts">
                  {card.sources.map(source => (
                    <div key={source.label} className="desk-fact">
                      <dt>{source.label}</dt>
                      <dd>{source.text}</dd>
                    </div>
                  ))}
                </dl>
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
        )
      })}
      <div className="desk-actions">
        {locked && !reviewed && <button type="button" className="tl-btn" disabled={busy} onClick={onStep}>Step bar</button>}
        {locked && !stoodDown && !reviewed && <button type="button" className="tl-btn tl-btn--quiet" disabled={busy} onClick={onStandDown}>Stand down</button>}
        {locked && !reviewed && <button type="button" className="tl-btn tl-btn--secondary" disabled={busy} onClick={onReview}>Mark session reviewed</button>}
      </div>
      <JournalForm snapshot={snapshot} busy={busy} onSubmit={onTrade} />
    </div>
  )
}
