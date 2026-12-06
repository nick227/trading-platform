import { useState } from 'react'
import SortableTable, { sortTableRows, toggleTableSort } from '../../ui/SortableTable'
import './platform-bots.css'
import ValueChart from '../../ui/ValueChart'
import { dateTime, money, moneyWhole, sessionDate, shares, signedMoney, tone } from '../../ui/format'
import { pctText } from '../strategies/strategiesApi'
import { ContentState } from '../../components/content/ContentBlocks'
import { ACTIVITY_LABEL, RECORDED_DISCLOSURE, STATUS_LABEL, cleanActivityRows, explainLatest, historyNote } from './platformBotsApi'
import { strategyDisplayName } from '../../ui/strategyPresentation'

function Kpi({ label, value, className = '', note = null, testId }) {
  return (
    <div className="tl-stat" data-testid={testId}>
      <dt>{label}</dt>
      <dd className={className}>{value}{note && <small>{note}</small>}</dd>
    </div>
  )
}

export function PerformanceKpis({ bot }) {
  const traded = bot.historyState !== 'no_trades'
  return (
    <dl className="tl-stats tl-stats--4 tl-stat-grid--flush" data-testid="recorded-kpis">
      <Kpi label="Starting capital" value={moneyWhole(bot.startingCapital)} />
      <Kpi label="Current value" value={money(bot.equity)} note={`Cash ${money(bot.cash)}`} />
      <Kpi
        label="Total return"
        value={traded ? pctText(bot.returnPct) : '—'}
        className={traded ? tone(bot.returnPct) : ''}
        note={traded ? null : 'No trades yet'}
        testId="recorded-return"
      />
      <Kpi label={`${bot.benchmark?.symbol ?? 'SPY'} over the same sessions`} value={pctText(bot.benchmark?.returnPct)} className={tone(bot.benchmark?.returnPct)} />
      <Kpi label="Realized profit/loss" value={signedMoney(bot.realizedPnl)} className={tone(bot.realizedPnl)} note={bot.closedTrades ? `${bot.closedTrades} closed${bot.winRate !== null && bot.winRate !== undefined ? ` · ${Math.round(bot.winRate * 100)}% won` : ''}` : 'No closed trades'} />
      <Kpi label="Unrealized profit/loss" value={signedMoney(bot.unrealizedPnl)} className={tone(bot.unrealizedPnl)} note={`${bot.openPositions ?? bot.positions?.length ?? 0} open`} />
      <Kpi label="Largest decline" value={traded ? `${Number(bot.maxDrawdownPct ?? 0).toFixed(2)}%` : '—'} />
      <Kpi label="Transactions" value={bot.transactionCount ?? 0} note={bot.lastTransactionAt ? `Last ${sessionDate(String(bot.lastTransactionAt).slice(0, 10), { year: true })}` : 'None yet'} />
    </dl>
  )
}

export function PerformanceChart({ bot, caption = true, height = 200, hideEmpty = false }) {
  const points = (bot.curve ?? []).map((p) => ({ t: p.date, v: p.equity }))
  if (points.length < 2 || (hideEmpty && bot.historyState === 'no_trades')) {
    if (hideEmpty || !caption) return null
    return <p className="tl-chart-caption" data-testid="recorded-chart-empty">The value chart appears after the bot has recorded two sessions.</p>
  }
  const markers = (bot.transactions ?? []).map((t) => ({ t: t.session, kind: t.side, label: `${t.side === 'buy' ? 'Bought' : 'Sold'} ${shares(t.quantity)} ${t.symbol} at ${money(t.price)}` }))
  return (
    <div data-testid="recorded-chart">
      <ValueChart
        points={points}
        secondaryPoints={(bot.benchmark?.curve ?? []).map((p) => ({ t: p.date, v: p.equity }))}
        secondaryLabel={`${bot.benchmark?.symbol ?? 'SPY'} buy and hold`}
        markers={markers}
        baseline={bot.startingCapital}
        baselineLabel={`Start ${moneyWhole(bot.startingCapital)}`}
        height={height}
        label={`${strategyDisplayName(bot)} recorded paper portfolio value`}
        minSpan={bot.startingCapital * 0.01}
      />
      {caption && <p className="tl-chart-caption">Portfolio value at each session’s close, compared with putting the same starting capital in {bot.benchmark?.symbol ?? 'SPY'} on the bot’s first session.</p>}
    </div>
  )
}

export function HoldingsTable({ positions = [], compactEmpty = false }) {
  if (!positions.length) {
    if (compactEmpty) return <p className="tl-compact-empty" data-testid="holdings-empty">No open positions — holding cash only.</p>
    return <ContentState title="No open positions" description="The bot holds only cash right now." testId="holdings-empty" />
  }
  return (
    <div className="tl-internal-scroll">
      <table className="tl-table" data-testid="holdings-table">
        <thead><tr><th>Stock</th><th className="r">Shares</th><th className="r">Average cost</th><th className="r">Last close</th><th className="r">Market value</th><th className="r">Unrealized</th></tr></thead>
        <tbody>
          {positions.map((p) => (
            <tr key={p.symbol}>
              <td><strong>{p.symbol}</strong></td>
              <td className="r">{shares(p.quantity)}</td>
              <td className="r">{money(p.avgCost)}</td>
              <td className="r">{money(p.mark)}</td>
              <td className="r">{money(p.marketValue)}</td>
              <td className={`r ${tone(p.unrealizedPnl)}`}>{signedMoney(p.unrealizedPnl)}{p.unrealizedPct !== null && p.unrealizedPct !== undefined ? ` (${pctText(p.unrealizedPct)})` : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const TRANSACTION_COLUMNS = [
  { id: 'session', label: 'Session' },
  { id: 'action', label: 'Action', value: row => `${row.side} ${row.symbol}` },
  { id: 'quantity', label: 'Shares', numeric: true },
  { id: 'price', label: 'Price', numeric: true },
  { id: 'value', label: 'Value', numeric: true },
  { id: 'realizedPnl', label: 'Realized', numeric: true },
]

export function TransactionsTable({ transactions = [], emptyTitle = 'No transactions yet', emptyDescription = 'Every simulated buy and sell this bot records will be listed here.', compactEmpty = false, showRealized = true }) {
  const [sort, setSort] = useState({ column: 'session', direction: 'desc' })
  const columns = showRealized ? TRANSACTION_COLUMNS : TRANSACTION_COLUMNS.filter(c => c.id !== 'realizedPnl')
  if (!transactions.length && compactEmpty) {
    return <p className="tl-compact-empty" data-testid="transactions-empty">No simulated transactions recorded yet.</p>
  }
  const rows = sortTableRows(transactions, columns, sort)
  return <SortableTable columns={columns} sort={sort} onSort={column => toggleTableSort(setSort, column)} testId="transactions-table">
    {rows.length === 0 ? <tr><td colSpan={columns.length} className="tl-portfolio-empty" data-testid="transactions-empty"><strong>{emptyTitle}</strong><p>{emptyDescription}</p></td></tr> : rows.map(t => <tr key={t.id}>
      <td><span className="tl-date-long">{sessionDate(t.session, { year: true })}</span><span className="tl-date-short" hidden>{sessionDate(t.session)}</span></td>
      <td><span className={t.side === 'buy' ? 'tl-pos' : 'tl-neg'}>{t.side === 'buy' ? 'Buy' : 'Sell'}</span> {t.symbol}</td>
      <td className="is-numeric tl-num">{shares(t.quantity)}</td>
      <td className="is-numeric tl-num">{money(t.price)}</td>
      <td className="is-numeric tl-num">{money(t.value)}</td>
      {showRealized && <td className={`is-numeric tl-num ${tone(t.realizedPnl)}`}>{t.realizedPnl == null ? '—' : signedMoney(t.realizedPnl)}</td>}
    </tr>)}
  </SortableTable>
}

const INSTRUCTION_STATUS = {
  queued: 'Pending',
  refused: 'Refused',
  cancelled: 'Cancelled',
  expired: 'Expired',
  failed: 'Failed',
}

export function InstructionsTable({ instructions = [] }) {
  if (!instructions.length) return <p className="tl-meta" data-testid="instructions-empty">No pending or unfilled instructions.</p>
  return <div className="tl-internal-scroll"><table className="tl-table" aria-label="Paper instructions" data-testid="instructions-table">
    <thead><tr><th>Submitted</th><th>Instruction</th><th>Shares</th><th>Eligible session</th><th>Status</th><th>Reason</th></tr></thead>
    <tbody>{instructions.map(row => <tr key={row.id}>
      <td>{dateTime(row.acceptedAt)}</td><td>{row.side === 'buy' ? 'Buy' : 'Sell'} {row.symbol}</td>
      <td>{shares(row.quantity)}</td><td>{row.eligibleSession ? sessionDate(row.eligibleSession, { year: true }) : '—'}</td>
      <td>{INSTRUCTION_STATUS[row.status] ?? row.status}</td><td>{row.reason ? row.reason.replaceAll('_', ' ') : 'Awaiting evaluation'}</td>
    </tr>)}</tbody></table></div>
}

export function ActivityList({ activity = [], compactEmpty = false }) {
  const rows = cleanActivityRows(activity)
  if (!rows.length) {
    if (compactEmpty) return <p className="tl-compact-empty" data-testid="activity-empty">No activity recorded yet.</p>
    return <ContentState title="No activity recorded yet" description="Each check the bot makes, and why it did or didn’t trade, appears here." testId="activity-empty" />
  }
  return (
    <ul className="tl-platform-activity" data-testid="activity-list">
      {rows.map((a, i) => (
        <li key={`${a.at}-${i}`} className={`tl-platform-activity__item tl-platform-activity__item--${a.kind}`}>
          <span className="tl-platform-activity__when">{new Date(a.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
          <span className="tl-platform-activity__kind">{ACTIVITY_LABEL[a.kind] ?? a.kind}</span>
          <span className="tl-platform-activity__text">{a.text}</span>
        </li>
      ))}
    </ul>
  )
}

/** The bot's most recent check and what came of it — the newest activity entry. */
export function LatestCheck({ bot }) {
  const latest = bot.activity?.[0] ?? null
  const durable = bot.latestEvaluation ?? null
  const latestAtMs = latest?.at ? new Date(latest.at).getTime() : 0
  const durableAtMs = durable?.evaluatedAt ? new Date(durable.evaluatedAt).getTime() : 0
  const preferDurable = Boolean(durable && (!latest || durableAtMs >= latestAtMs))
  const at = (preferDurable ? durable.evaluatedAt : null) ?? bot.lastEvaluationAt ?? latest?.at ?? durable?.evaluatedAt ?? null
  const message = preferDurable
    ? (durable.humanSummary || explainLatest({ kind: 'waiting', summary: durable.humanSummary, reason: durable.reasonCode }))
    : (explainLatest(latest) ?? (at ? 'Checked — nothing to report yet.' : 'Not checked yet.'))
  return (
    <div className="tl-notice" data-testid="recorded-latest-check">
      <strong>Latest check{at ? `, ${dateTime(at)}` : ''}:</strong> {message}
      {bot.status !== 'running' && <span className="tl-muted"> The bot is {String(STATUS_LABEL[bot.status] ?? bot.status).toLowerCase()}.</span>}
    </div>
  )
}

/** Full recorded-results panel for one platform bot. Works for zero, limited and long histories. */
export default function RecordedPerformance({ bot }) {
  return (
    <div className="tl-recorded" data-testid="recorded-performance" data-history={bot.historyState}>
      <p className="tl-content-help" data-testid="recorded-history-note">
        <strong>Paper trading · {STATUS_LABEL[bot.status] ?? bot.status}.</strong> {historyNote(bot)}.
        {bot.asOf ? ` Values as of the ${sessionDate(bot.asOf, { year: true })} close.` : ''}
      </p>
      <LatestCheck bot={bot} />
      <PerformanceKpis bot={bot} />
      <PerformanceChart bot={bot} hideEmpty />
      <h3 className="tl-content-subheading">Current positions</h3>
      <HoldingsTable positions={bot.positions} compactEmpty />
      <h3 className="tl-content-subheading">Transaction history</h3>
      <TransactionsTable transactions={bot.transactions} compactEmpty />
      <h3 className="tl-content-subheading">Paper instructions</h3>
      <InstructionsTable instructions={bot.instructions} />
      <h3 className="tl-content-subheading">Recent activity</h3>
      <ActivityList activity={bot.activity} compactEmpty />
      <p className="tl-public-disclosure tl-small tl-muted">{RECORDED_DISCLOSURE}</p>
    </div>
  )
}
