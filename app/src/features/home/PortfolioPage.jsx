import TableSection from '../../ui/TableSection'
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { get } from '../../api/client'
import { normalizeValuation, portfolioTypeLabel } from './homeApi'
import { loadMyBots } from '../bots/botsApi'
import { loadMySyncs, loadSavedLists } from '../community/communityApi'
import { loadTransactions } from './homeApi'
import SyncedSection from './SyncedSection'
import SavedListsSection from './SavedListsSection'
import SortableTable, { toggleTableSort } from '../../ui/SortableTable'
import { TransactionsTable } from '../platformBots/RecordedPerformance'
import ActivityFeed from '../../ui/ActivityFeed'
import { useBotControls } from '../../ui/useBotControls'
import { EmergencyBanner, useEmergencyStop } from '../../ui/Safety'
import { money, sessionDate, shares, signedMoney, signedPct, tone } from '../../ui/format'
import HoldingDetail from './HoldingDetail'
import './portfolio-page.css'

const COLUMNS = [
  { id: 'symbol', label: 'Holding', numeric: false },
  { id: 'quantity', label: 'Shares', numeric: true, detail: true },
  { id: 'price', label: 'Last price', numeric: true, detail: true },
  { id: 'marketValue', label: 'Value', numeric: true },
  { id: 'unrealizedPnl', label: 'Gain / loss', numeric: true },
]

/** The selected portfolio: value, holdings, pending orders, and completed transactions. */
async function loadPortfolio(portfolioId) {
  const query = portfolioId ? { portfolioId } : {}
  const [valuationResult, botsResult, transactionsResult, syncResult, savedResult, portfoliosResult] = await Promise.allSettled([
    get('/account/valuation', query), loadMyBots(portfolioId), loadTransactions(null, portfolioId), loadMySyncs(), loadSavedLists(), get('/portfolios')
  ])
  const valuation = valuationResult.status === 'fulfilled'
    ? normalizeValuation(valuationResult.value) : null
  const mine = botsResult.status === 'fulfilled' ? botsResult.value : null
  return {
    valuation,
    valuationError: valuationResult.status === 'rejected' ? 'Portfolio figures are temporarily unavailable.' : null,
    bots: mine?.myBots ?? [],
    syncs: syncResult.status === 'fulfilled' ? syncResult.value?.syncs ?? [] : [],
    savedLists: savedResult.status === 'fulfilled' ? savedResult.value?.buyLists ?? [] : [],
    transactions: transactionsResult.status === 'fulfilled' ? transactionsResult.value?.items ?? [] : [],
    portfolios: portfoliosResult.status === 'fulfilled' && Array.isArray(portfoliosResult.value) ? portfoliosResult.value : [],
  }
}

function syncAndOrderActivity(transactions, simulated, syncs) {
  const txItems = (transactions ?? []).flatMap(row => {
    const side = String(row.side || '').toLowerCase()
    const sell = side === 'sell'
    if (row.status === 'filled' && Number(row.filledQuantity) > 0) {
      return [{
        id: `fill:${row.id}`,
        at: row.filledAt || row.createdAt,
        kind: 'trade',
        category: 'fill',
        title: `${sell ? 'Sold' : 'Bought'} ${shares(row.filledQuantity)} at ${money(row.filledPrice)}`,
        symbol: row.symbol,
        simulated
      }]
    }
    if (PENDING.has(row.status)) {
      return [{
        id: `queued:${row.id}`,
        at: row.createdAt || row.scheduledFor,
        kind: 'decision',
        category: 'order',
        title: `Queued ${side.toUpperCase()} ${shares(row.quantity)} for next eligible open`,
        symbol: row.symbol,
        simulated
      }]
    }
    if (row.status === 'refused' || row.refusalReason) {
      return [{
        id: `refused:${row.id}`,
        at: row.createdAt,
        kind: 'risk',
        category: 'risk',
        title: `Declined ${side.toUpperCase()} ${shares(row.quantity)} — ${row.refusalReason || 'policy_refused'}`,
        symbol: row.symbol,
        simulated
      }]
    }
    return []
  })
  const syncItems = (syncs ?? []).flatMap(sync => {
    const label = sync.displayName || sync.handle
    if (!sync.broadcasting || sync.simulationStatus === 'not_broadcasting') {
      return [{
        id: `sync:${sync.handle}:paused`,
        at: sync.broadcastingSince || sync.syncedSince,
        kind: 'decision',
        category: 'signal',
        title: `${label}: broadcasting paused — Sync inactive`,
        simulated: true
      }]
    }
    if (sync.sourceBotEnabled === false || sync.simulationStatus === 'source_paused') {
      return [{
        id: `sync:${sync.handle}:source_paused`,
        at: sync.latestEvaluation?.evaluatedAt || sync.syncedSince,
        kind: 'decision',
        category: 'signal',
        title: `${label}: source program is paused`,
        simulated: true
      }]
    }
    if (sync.latestEvaluation?.humanSummary) {
      return [{
        id: `sync:${sync.handle}:eval:${sync.latestEvaluation.session}`,
        at: sync.latestEvaluation.evaluatedAt || sync.syncedSince,
        kind: 'decision',
        category: 'signal',
        title: `${label} checked (${sync.latestEvaluation.session}): ${sync.latestEvaluation.humanSummary}`,
        simulated: true
      }]
    }
    return []
  })
  return [...txItems, ...syncItems]
}

export function sortPortfolioPositions(positions, column, direction = 'desc') {
  const numeric = COLUMNS.find(item => item.id === column)?.numeric
  const multiplier = direction === 'asc' ? 1 : -1
  return [...positions].sort((a, b) => {
    const av = a[column]
    const bv = b[column]
    // Missing market prices stay last, whether ascending or descending.
    if (av == null && bv != null) return 1
    if (bv == null && av != null) return -1
    if (av == null && bv == null) return a.symbol.localeCompare(b.symbol)
    const compare = numeric ? Number(av) - Number(bv) : String(av).localeCompare(String(bv))
    return (compare || a.symbol.localeCompare(b.symbol)) * multiplier
  })
}

const PENDING = new Set(['queued', 'processing', 'submitted', 'partially_filled'])

function orderKind(sourceId) {
  if (sourceId === 'paper-wait:target') return 'Target price'
  if (sourceId === 'paper-wait:conditional') return 'Conditional'
  if (sourceId === 'paper-now') return 'Immediate'
  return 'Pending'
}

function PendingOrders({ rows }) {
  const pending = rows.filter(row => PENDING.has(row.status))
  if (!pending.length) return null
  return (
    <section className="tl-section" id="pending" aria-labelledby="portfolio-pending-title">
      <h2 className="tl-section-title" id="portfolio-pending-title">Pending activity</h2>
      <p className="tl-muted">Waiting orders use the latest completed session close. The paper simulation evaluates them after that close, with the browser closed.</p>
      <ul className="tl-list">
        {pending.map(row => (
          <li key={row.id}>
            {orderKind(row.sourceId)} · {String(row.side || '').toUpperCase()} {shares(row.quantity)} {row.symbol} at {money(row.intentPrice ?? row.price)}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Metric({ title, value }) {
  return <div className="tl-portfolio-metric">
    <dt>{title}</dt><dd className="tl-num">{value}</dd>
  </div>
}

export default function PortfolioPage() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const { stop, clear } = useEmergencyStop()
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  const [sort, setSort] = useState({ column: 'marketValue', direction: 'desc' })
  const [open, setOpen] = useState(null)
  const [showAllHoldings, setShowAllHoldings] = useState(false)
  const [showAllActivity, setShowAllActivity] = useState(false)

  const selectedId = params.get('portfolio')
  const load = useCallback(async () => {
    setState(current => ({ ...current, status: 'loading' }))
    try {
      const data = await loadPortfolio(selectedId)
      setState({ status: 'ready', data, error: null })
    } catch (error) {
      setState({ status: 'error', data: null, error: error.message || 'Portfolio unavailable' })
    }
  }, [selectedId])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    const holding = params.get('holding')
    if (holding) setOpen(holding.toUpperCase())
  }, [params])

  // Old /bots and /history links land on these sections.
  useEffect(() => {
    if (state.status !== 'ready' || !location.hash) return
    document.getElementById(location.hash === '#activity' ? 'transactions' : location.hash.slice(1))?.scrollIntoView?.({ block: 'start' })
  }, [state.status, location.hash])

  const controls = useBotControls(fn => setState(current => current.data
    ? { ...current, data: { ...current.data, bots: fn(current.data.bots) } } : current))

  const data = state.data
  const v = data?.valuation
  const positions = v?.positions ?? []
  const sorted = useMemo(() => sortPortfolioPositions(positions, sort.column, sort.direction), [positions, sort])
  const activity = useMemo(() => syncAndOrderActivity(data?.transactions, data?.valuation?.simulated === true, data?.syncs)
    .sort((a, b) => new Date(b.at ?? 0) - new Date(a.at ?? 0)), [data])
  const portfolios = data?.portfolios ?? []
  const accountLabel = v?.environment ? portfolioTypeLabel(v.environment) : (v?.simulated ? 'TradeLoom Paper' : 'Portfolio')
  const hasReturns = v?.fillCount > 0 && v.totalPnl != null
  const chooseSort = column => toggleTableSort(setSort, column)

  return <main className="tl-page tl-portfolio-page" data-testid="portfolio-page">
    <EmergencyBanner stop={stop} onClear={clear} />
    <header className="tl-portfolio-header">
      <h1>Portfolio</h1>
      <button className="tl-btn tl-btn--quiet tl-btn--sm" type="button" onClick={load}
        disabled={state.status === 'loading'}>{state.status === 'loading' ? 'Refreshing…' : 'Refresh'}</button>
    </header>

    {state.status === 'loading' && !data && <p role="status">Loading portfolio…</p>}
    {state.status === 'error' && <div role="alert" className="tl-content-state tl-content-state--error">
      <strong>{state.error}</strong><button className="tl-btn tl-btn--secondary" onClick={load}>Retry</button>
    </div>}

    {data && <>
      <section aria-labelledby="portfolio-balance-title" className="tl-portfolio-summary">
        {portfolios.length > 1 && <div className="tl-portfolio-books">
          {portfolios.map(portfolio => (
            <button key={portfolio.id} type="button" className={portfolio.id === (selectedId || v?.portfolioId) ? 'tl-btn tl-btn--sm' : 'tl-btn tl-btn--quiet tl-btn--sm'}
              onClick={() => setParams(current => { const next = new URLSearchParams(current); next.set('portfolio', portfolio.id); return next })}>
              {portfolioTypeLabel(portfolio.environment)}
            </button>
          ))}
        </div>}
        <p className="tl-portfolio-overline" id="portfolio-balance-title">{accountLabel}</p>
        <p className="tl-portfolio-valued-at">Account value</p>
        <div className="tl-portfolio-equity tl-num" data-testid="balance-equity">{v?.source !== 'none' && v?.equity != null ? money(v.equity) : '—'}</div>
        {hasReturns && <p className={`tl-portfolio-return ${tone(v.totalPnl)}`} data-testid="portfolio-total-pnl">
          {signedMoney(v.totalPnl)} ({signedPct(v.totalPnlPct)}) <span>total return</span>
        </p>}
        {v?.source === 'unavailable' && <p className="tl-portfolio-valued-at" data-testid="portfolio-unavailable">
          {accountLabel} account information is unavailable.
        </p>}
        {v?.fillCount === 0 && v.source !== 'none' && v.source !== 'unavailable' && <p className="tl-portfolio-no-trades" data-testid="portfolio-all-cash">
          All cash — no trades yet.
        </p>}
        {v?.equity == null && v?.unpricedSymbols?.length > 0 &&
          <p className="tl-portfolio-valued-at">Total unavailable because current prices are missing for {v.unpricedSymbols.join(', ')}.</p>}
        {data.valuationError && <p role="alert">{data.valuationError}</p>}
        {v?.source === 'none' && <p className="tl-portfolio-valued-at">
          No account balance is available. <Link to="/profile">Connect a paper account</Link>.
        </p>}
        {v && v.source !== 'none' && <dl className="tl-portfolio-metrics">
          <Metric title="Available cash" value={money(v.availableCash ?? v.cash)} />
          <Metric title="Total return" value={hasReturns ? signedPct(v.totalPnlPct) : '0.00%'} />
        </dl>}
      </section>

      <PendingOrders rows={data.transactions ?? []} />

      {v && v.source !== 'none' && <TableSection id="holdings" titleId="portfolio-holdings-title"
        title={<>Holdings</>}
        action={positions.length > 5 && <button type="button" className="tl-btn tl-btn--quiet tl-btn--sm" onClick={() => setShowAllHoldings(value => !value)}>{showAllHoldings ? 'Show less' : 'View all'}</button>}>
        <SortableTable columns={COLUMNS} sort={sort} onSort={chooseSort} testId="holdings-table">
              {!sorted.length ? <tr><td colSpan={COLUMNS.length} className="tl-portfolio-empty">
                <strong>No recorded simulated holdings.</strong>
              </td></tr> : (showAllHoldings ? sorted : sorted.slice(0, 5)).map(p => {
                const expanded = open === p.symbol
                return <Fragment key={p.symbol}>
                  <tr className={expanded ? 'is-expanded' : ''} data-testid="holding-row">
                    <td><button type="button" className="tl-portfolio-symbol" aria-expanded={expanded}
                      aria-controls={`holding-detail-panel-${p.symbol}`}
                      onClick={() => setOpen(expanded ? null : p.symbol)}>
                      <strong>{p.symbol}</strong><span aria-hidden="true">{expanded ? '▴' : '▾'}</span>
                    </button></td>
                    <td className="is-numeric is-detail tl-num">{shares(p.quantity)}</td>
                    <td className="is-numeric is-detail tl-num">{money(p.price)}</td>
                    <td className="is-numeric tl-num">{money(p.marketValue)}</td>
                    <td className={`is-numeric tl-num ${tone(p.unrealizedPnl)}`}>
                      {signedMoney(p.unrealizedPnl)}
                      <span className="tl-portfolio-return-pct">{signedPct(p.unrealizedPct, 1)}</span>
                    </td>
                  </tr>
                  {expanded && <tr><td colSpan={COLUMNS.length} className="tl-portfolio-holding-detail">
                    <div id={`holding-detail-panel-${p.symbol}`}>
                      <HoldingDetail position={p} bots={data.bots} busy={controls.busy} onToggleBot={controls.toggle} />
                    </div>
                  </td></tr>}
                </Fragment>
              })}
        </SortableTable>
      </TableSection>}

      <TableSection id="transactions" titleId="portfolio-transactions-title" title="Transactions">
        <TransactionsTable
          transactions={(data?.transactions ?? []).filter(row => row.status === 'filled').map(row => ({
            id: row.id,
            session: String(row.filledAt || row.createdAt || '').slice(0, 10),
            side: String(row.side || '').toLowerCase(),
            symbol: row.symbol,
            quantity: row.filledQuantity ?? row.quantity,
            price: row.filledPrice,
            value: Number(row.filledQuantity ?? row.quantity) * Number(row.filledPrice),
            realizedPnl: null
          }))}
          emptyTitle="No transactions yet"
          emptyDescription="Buys and sells on this paper account are listed here."
        />
      </TableSection>

      <SavedListsSection lists={data.savedLists ?? []} />

      <section className="tl-section" id="activity" aria-labelledby="portfolio-activity-title">
        <div className="tl-section-head">
          <h2 className="tl-section-title" id="portfolio-activity-title">Recent activity</h2>
          {activity.length > 5 && <button type="button" className="tl-btn tl-btn--quiet tl-btn--sm" onClick={() => setShowAllActivity(value => !value)}>{showAllActivity ? 'Show less' : 'View all'}</button>}
        </div>
        <ActivityFeed items={activity} limit={showAllActivity ? activity.length : 5} showLensControl={false} routine="summary" details={false} testId="activity-list" empty="Nothing has happened yet." />
      </section>

      <SyncedSection
        syncs={data.syncs ?? []}
        onUnsync={handle => setState(current => current.data ? {
          ...current,
          data: { ...current.data, syncs: current.data.syncs.filter(sync => sync.handle !== handle) }
        } : current)}
      />
    </>}
  </main>
}
