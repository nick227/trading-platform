import { Fragment } from 'react'
import {
  BLOCK_COPY, OUTCOME_LABEL, PLAYBOOK_LABEL, SKIP_LABEL, VIOLATION_LABEL, clock, rMultiple
} from './copy.js'
import { ledgerLine, realizedUsd } from './dollarRisk.js'

function tradeLedger(symbol, trade) {
  if (trade.exitPrice == null || trade.realizedR == null) return rMultiple(trade.realizedR)
  const usd = realizedUsd(symbol, trade.direction, trade.entryPrice, trade.exitPrice, trade.contractSize ?? 1)
  return ledgerLine(usd, trade.realizedR) ?? rMultiple(trade.realizedR)
}

export default function DeskSummary({ snapshot, audit }) {
  if (!audit) return null
  const process = audit.journal.filter(trade => trade.outcomeCategory !== 'RULE_VIOLATION')
  const broken = audit.journal.filter(trade => trade.outcomeCategory === 'RULE_VIOLATION')
  const quiet = !audit.journal.length && !audit.skipped.length && !audit.gates.length
  if (quiet && snapshot.lifecycleState !== 'AUDITED') return null
  return (
    <section className="tl-section" aria-labelledby="desk-summary-title">
      <div className="tl-section-head"><h2 className="tl-section-title" id="desk-summary-title">Session review</h2></div>
      <p className="tl-section-note">Session setup: {PLAYBOOK_LABEL[snapshot.context.activePlaybookId]}. Dollar drawdown is not applied.</p>
      {snapshot.context.hourlyDriftNote && <p>{snapshot.context.hourlyDriftNote}</p>}
      <div className="tl-card-shell">
        <h3 className="tl-section-title">Process outcomes</h3>
        {process.length === 0 ? <p className="tl-help">No journal trades.</p> : (
          <dl className="tl-fact-rows">
            {process.map(trade => (
              <div key={trade.id}>
                <dt>{trade.direction === 'SHORT' ? 'Short' : 'Long'} · {OUTCOME_LABEL[trade.outcomeCategory] ?? 'Open'}</dt>
                <dd>{tradeLedger(snapshot.symbol, trade)}</dd>
              </div>
            ))}
          </dl>
        )}
        <h3 className="tl-section-title">Rule violations</h3>
        {broken.length === 0 ? <p className="tl-help">None.</p> : (
          <dl className="tl-fact-rows">
            {broken.map(trade => (
              <div key={trade.id}>
                <dt>{VIOLATION_LABEL[trade.violationTag] ?? 'Rule violation'}</dt>
                <dd>{tradeLedger(snapshot.symbol, trade)}</dd>
              </div>
            ))}
          </dl>
        )}
        <h3 className="tl-section-title">Skipped setups</h3>
        {audit.skipped.length === 0 ? <p className="tl-help">None.</p> : (
          <dl className="tl-fact-rows">
            {audit.skipped.map(skip => (
              <div key={`${skip.candidatePlaybook}-${skip.blockedByGate}`}>
                <dt>{PLAYBOOK_LABEL[skip.candidatePlaybook]} · {SKIP_LABEL[skip.blockedByGate] ?? 'Skipped'}</dt>
                <dd>Hypothetical {skip.hypotheticalR == null ? '—' : rMultiple(skip.hypotheticalR)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      {audit.gates.length > 0 && (
        <details className="tl-evidence">
          <summary>Evaluation history</summary>
          <div className="tl-evidence-body">
            <dl>
              {audit.gates.map(gate => (
                <Fragment key={gate.barTimestamp}>
                  <dt>{clock(gate.barTimestamp)}</dt>
                  <dd>{gate.overallStatus === 'PASS' ? 'All setup evaluation criteria passed' : BLOCK_COPY[gate.blockReason]}</dd>
                </Fragment>
              ))}
            </dl>
          </div>
        </details>
      )}
    </section>
  )
}
