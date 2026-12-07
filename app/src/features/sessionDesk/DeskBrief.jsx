import AdherenceTriad from './AdherenceTriad'
import JournalForm from './JournalForm'
import RiskBudgetField from './RiskBudgetField'
import { buildMessageLog } from './messageLog.js'
import { DEFAULT_PLAYBOOK } from './playbooks.js'

export default function DeskBrief({
  snapshot,
  gates,
  skipped,
  busy,
  onStep,
  onStandDown,
  onReview,
  onTrade,
  onAdherence,
  playbookId = DEFAULT_PLAYBOOK,
  riskBudgetUsd = null,
  onRiskBudgetChange
}) {
  const locked = snapshot.lifecycleState !== 'PRE_MARKET_LOCK'
  const stoodDown = snapshot.lifecycleState === 'STAND_DOWN'
  const reviewed = snapshot.lifecycleState === 'AUDITED'
  const cards = buildMessageLog(snapshot, gates, playbookId, { riskBudgetUsd, skipped })

  return (
    <div className="desk-log">
      {cards.map(card => (
        <article key={card.id} className="desk-message">
          <header className="desk-message-head">
            {card.title ? <h2 className="desk-message-title">{card.title}</h2> : null}
            <p className="desk-message-when">{card.when}</p>
          </header>
          <div className="desk-message-main">
            {card.paragraphs.map(paragraph => (
              <p key={paragraph} className="desk-message-body">{paragraph}</p>
            ))}
            {card.status ? <p className="desk-status">{card.status}</p> : null}
            {card.id === 'morning-plan' && onRiskBudgetChange ? (
              <RiskBudgetField value={riskBudgetUsd} onChange={onRiskBudgetChange} />
            ) : null}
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
      {!reviewed && (
        <AdherenceTriad
          value={snapshot.adherenceStatus ?? null}
          busy={busy}
          disabled={!locked}
          onChange={onAdherence}
        />
      )}
      <div className="desk-actions">
        {locked && !reviewed && <button type="button" className="tl-btn" disabled={busy} onClick={onStep}>Step bar</button>}
        {locked && !stoodDown && !reviewed && <button type="button" className="tl-btn tl-btn--quiet" disabled={busy} onClick={onStandDown}>Stand down</button>}
        {locked && !reviewed && <button type="button" className="tl-btn tl-btn--secondary" disabled={busy} onClick={onReview}>Mark session reviewed</button>}
      </div>
      <JournalForm snapshot={snapshot} busy={busy} onSubmit={onTrade} riskBudgetUsd={riskBudgetUsd} />
    </div>
  )
}
