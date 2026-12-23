import styles from './ReconciliationSummaryCard.module.css'

const money = (cents) => `${cents < 0 ? '−' : ''}${(Math.abs(cents) / 100).toLocaleString('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2,
})}`
const signed = (value) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}`

/**
 * Standalone, read-only view of buildReconciliationReport's output. No fetching or
 * ritual state. Mount with <ReconciliationSummaryCard report={report} />.
 * isExactMatch is redundant with pnlDriftCents; the numeric drift is authoritative.
 * A missing report renders nothing, rather than implying an empty exact match.
 */
export function ReconciliationSummaryCard({ report }) {
  if (!report) return null
  const {
    deskRealizedPnlCents, pnlDriftCents, unplannedCount, unplannedSymbols,
    entrySlippageByEvent, untrackedBrokerPositions, shortNotTrackedCount,
  } = report
  const exact = pnlDriftCents === 0
  const entries = Object.entries(entrySlippageByEvent)

  return (
    <section className={styles.card} aria-label="Broker reconciliation">
      <header className={styles.header}>
        <h3>Broker reconciliation</h3>
        <span role="status" className={`${styles.pill} ${exact ? styles.exact : styles.warning}`}>
          {exact ? 'Exact match' : `P&L drift · ${signed(pnlDriftCents)}¢`}
        </span>
      </header>
      <dl className={styles.summary}>
        <div><dt>Desk realized P&L</dt><dd className={styles.amount}>{money(deskRealizedPnlCents)}</dd></div>
        <div><dt>Unplanned broker fills</dt><dd>
          {unplannedCount}{unplannedSymbols.length > 0 && ` · ${unplannedSymbols.join(', ')}`}
        </dd></div>
      </dl>
      {!exact && <p className={styles.warning}>
        Broker realized P&L is {Math.abs(pnlDriftCents)}¢ {pnlDriftCents > 0 ? 'higher' : 'lower'} than the desk.
      </p>}
      {untrackedBrokerPositions.length > 0 && <p className={styles.warning}>
        <strong>Untracked broker positions:</strong> {untrackedBrokerPositions.join(', ')}.
        {' '}Open at the broker with no matching open desk quantity.
      </p>}
      {shortNotTrackedCount > 0 && <p className={styles.warning}>
        <strong>Shorts not tracked: {shortNotTrackedCount}.</strong>
        {" The daily loss lock cannot see a short's P&L."}
      </p>}
      {entries.length > 0 && <div className={styles.slippage}>
        <h4>Entry slippage</h4>
        <p className={styles.muted}>Positive means a higher buy price than planned.</p>
        <dl className={styles.entries}>
          {entries.map(([eventId, entry]) => <div key={eventId}>
            <dt>Event {eventId}</dt>
            <dd>
              <span>Planned {money(entry.plannedPriceCents)} → filled {money(entry.actualPriceCents)}</span>
              <span className={styles.amount}>{signed(entry.slippageCents)}¢ · {signed(entry.slippageBps)} bps</span>
            </dd>
          </div>)}
        </dl>
      </div>}
    </section>
  )
}
