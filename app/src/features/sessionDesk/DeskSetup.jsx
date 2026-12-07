import JournalForm from './JournalForm'
import { BLOCK_COPY, GATE_COPY, PLAYBOOK_LABEL, ROUTE_LABEL, STAND_DOWN_LABEL, STRUCTURE_LABEL, VOLATILITY_LABEL, price } from './copy.js'

export default function DeskSetup({ snapshot, busy, onLock, onStep, onStandDown, onReview, onTrade }) {
  const { context, fourGates, lifecycleState, standDownReason, chart } = snapshot
  const locked = lifecycleState !== 'PRE_MARKET_LOCK'
  const stoodDown = lifecycleState === 'STAND_DOWN'
  const reviewed = lifecycleState === 'AUDITED'
  return (
    <section className="tl-card-shell" aria-labelledby="desk-setup-title">
      <h2 className="tl-section-title" id="desk-setup-title">{PLAYBOOK_LABEL[context.activePlaybookId]}</h2>
      <p className="desk-note">{STRUCTURE_LABEL[context.structureState]} · {VOLATILITY_LABEL[context.volatilityState]}</p>
      <dl className="tl-fact-rows">
        <div><dt>Value area high</dt><dd>{price(chart.valueArea.vah)}</dd></div>
        <div><dt>Point of control</dt><dd>{price(chart.valueArea.poc)}</dd></div>
        <div><dt>Value area low</dt><dd>{price(chart.valueArea.val)}</dd></div>
        <div><dt>Target zone</dt><dd>{price(chart.lockedZone.low)} – {price(chart.lockedZone.high)}</dd></div>
        <div><dt>Invalidation</dt><dd>{price(chart.hardInvalidation)}</dd></div>
      </dl>
      {context.hourlyDriftNote && <p>{context.hourlyDriftNote}</p>}
      <h3 className="tl-section-title">Playbooks</h3>
      <dl className="tl-fact-rows">
        {context.playbookRouting.map(item => (
          <div key={item.playbookId}><dt>{PLAYBOOK_LABEL[item.playbookId]}</dt><dd>{ROUTE_LABEL[item.status]}</dd></div>
        ))}
      </dl>
      {locked && (
        <>
          <h3 className="tl-section-title">Four checks</h3>
          {fourGates.barTimestamp == null ? <p className="tl-help">No bar has been checked yet.</p> : (
            <dl className="tl-fact-rows">
              {GATE_COPY.map(([key, label]) => (
                <div key={key}><dt>{label}</dt><dd>{fourGates[key] ? 'Passed' : 'Blocked'}</dd></div>
              ))}
            </dl>
          )}
          {fourGates.blockedByGate && <p>{BLOCK_COPY[fourGates.blockedByGate]}</p>}
          {fourGates.qualified && <p>All four checks passed.</p>}
        </>
      )}
      <div className="desk-actions">
        {!locked && <button type="button" className="tl-btn tl-btn--primary" disabled={busy} onClick={onLock}>Lock plan</button>}
        {locked && !reviewed && <button type="button" className="tl-btn" disabled={busy} onClick={onStep}>Step bar</button>}
        {locked && !stoodDown && !reviewed && <button type="button" className="tl-btn tl-btn--quiet" disabled={busy} onClick={onStandDown}>Stand down</button>}
        {locked && !reviewed && <button type="button" className="tl-btn tl-btn--secondary" disabled={busy} onClick={onReview}>Mark session reviewed</button>}
      </div>
      {stoodDown && (
        <div className="tl-section">
          <h3 className="tl-section-title">Stood down</h3>
          <p>{STAND_DOWN_LABEL[standDownReason]}</p>
        </div>
      )}
      <JournalForm snapshot={snapshot} busy={busy} onSubmit={onTrade} />
    </section>
  )
}
