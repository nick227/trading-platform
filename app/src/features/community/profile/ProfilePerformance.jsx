import { PerformanceChart, HoldingsTable, TransactionsTable, InstructionsTable } from '../../platformBots/RecordedPerformance'
import { historyNote } from '../../platformBots/platformBotsApi'
import { ContentState } from '../../../components/content/ContentBlocks'
import { money, signedMoney, tone } from '../../../ui/format'
import { pctText } from '../../strategies/strategiesApi'

/**
 * Recorded paper performance and holdings, in separate cards. Missing history stays missing.
 * compact (analyst profiles): an untraded portfolio is one card, without empty tables.
 */
export default function ProfilePerformance({ simulation, compact = false }) {
  if (!simulation) return <ContentState title="No simulated record" testId="performance-empty" />
  const traded = simulation.historyState !== 'no_trades'
  const benchmark = simulation.benchmark?.symbol || 'SPY'
  const positions = simulation.positions || []
  if (!traded && !positions.length) {
    return (
      <>
        <section className="tl-card-shell" data-testid="profile-recorded-simulation" data-history={simulation.historyState}>
          <h2 className="tl-section-title">Paper portfolio</h2>
          <p className="tl-metric">{money(simulation.equity)}</p>
          <p className="tl-meta">{historyNote(simulation)} · 0 open positions</p>
          <p className="tl-meta">{simulation.disclosure}</p>
        </section>
        {compact && !simulation.transactions?.length ? null : (
          <section className="tl-card-shell" aria-label="Transaction history">
            <h2 className="tl-section-title">Transaction history</h2>
            <TransactionsTable transactions={simulation.transactions} />
          </section>
        )}
        {compact && !simulation.instructions?.length ? null : (
          <section className="tl-card-shell" aria-label="Paper instructions">
            <h2 className="tl-section-title">Paper instructions</h2>
            <InstructionsTable instructions={simulation.instructions} />
          </section>
        )}
      </>
    )
  }
  return (
    <>
      <section className="tl-card-shell" data-testid="profile-recorded-simulation" data-history={simulation.historyState}>
        <h2 className="tl-section-title">Performance</h2>
        <p className="tl-metric">{money(simulation.equity)}</p>
        <p className={`tl-body ${traded ? tone(simulation.returnPct) : ''}`}>{traded ? pctText(simulation.returnPct) : '—'} total return</p>
        <p className="tl-meta">{benchmark} {pctText(simulation.benchmark?.returnPct)} over the same sessions</p>
        <div className="tl-chart">
          <PerformanceChart bot={simulation} caption={false} height={280} />
        </div>
        <dl className="tl-metric-grid">
          <div><dt>Realized</dt><dd className={tone(simulation.realizedPnl)}>{signedMoney(simulation.realizedPnl)}</dd></div>
          <div><dt>Unrealized</dt><dd className={tone(simulation.unrealizedPnl)}>{signedMoney(simulation.unrealizedPnl)}</dd></div>
          <div><dt>Transactions</dt><dd>{simulation.transactionCount ?? 0}</dd></div>
        </dl>
        <p className="tl-meta">{historyNote(simulation)}</p>
        <p className="tl-meta">{simulation.disclosure}</p>
      </section>
      <section className="tl-card-shell" aria-label="Holdings">
        <h2 className="tl-section-title">Holdings</h2>
        {positions.length
          ? <HoldingsTable positions={positions} />
          : <p className="tl-body">No holdings recorded.</p>}
      </section>
      <section className="tl-card-shell" aria-label="Transaction history">
        <h2 className="tl-section-title">Transaction history</h2>
        <TransactionsTable transactions={simulation.transactions} />
      </section>
      <section className="tl-card-shell" aria-label="Paper instructions">
        <h2 className="tl-section-title">Paper instructions</h2>
        <InstructionsTable instructions={simulation.instructions} />
      </section>
    </>
  )
}
