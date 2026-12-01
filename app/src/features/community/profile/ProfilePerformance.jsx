import { PerformanceChart, HoldingsTable } from '../../platformBots/RecordedPerformance'
import { historyNote } from '../../platformBots/platformBotsApi'
import { ContentState } from '../../../components/content/ContentBlocks'
import { money, signedMoney, tone } from '../../../ui/format'
import { pctText } from '../../strategies/strategiesApi'

/** Recorded paper performance. Missing history stays missing. */
export default function ProfilePerformance({ simulation }) {
  if (!simulation) return <ContentState title="No simulated record" testId="performance-empty" />
  const traded = simulation.historyState !== 'no_trades'
  const benchmark = simulation.benchmark?.symbol || 'SPY'
  return (
    <section className="tl-studio-card" data-testid="profile-recorded-simulation" data-history={simulation.historyState}>
      <p className="tl-perf-value">{money(simulation.equity)}</p>
      <p className={`tl-perf-return ${traded ? tone(simulation.returnPct) : ''}`}>{traded ? pctText(simulation.returnPct) : '—'} total return</p>
      <p className="tl-perf-bench">{benchmark} {pctText(simulation.benchmark?.returnPct)} over the same sessions</p>
      <PerformanceChart bot={simulation} caption={false} />
      <dl className="tl-perf-grid">
        <div><dt>Realized</dt><dd className={tone(simulation.realizedPnl)}>{signedMoney(simulation.realizedPnl)}</dd></div>
        <div><dt>Unrealized</dt><dd className={tone(simulation.unrealizedPnl)}>{signedMoney(simulation.unrealizedPnl)}</dd></div>
        <div><dt>Transactions</dt><dd>{simulation.transactionCount ?? 0}</dd></div>
      </dl>
      <p className="tl-list-disclosure">{historyNote(simulation)}</p>
      {simulation.positions?.length > 0 && <HoldingsTable positions={simulation.positions} />}
      <p className="tl-list-disclosure">{simulation.disclosure}</p>
    </section>
  )
}
