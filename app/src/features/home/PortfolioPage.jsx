import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { get } from '../../api/client'
import PaperOrderTicket from '../orders/components/PaperOrderTicket.jsx'
import { executionToItems } from '../../api/services/botDashboardService'
import { normalizeValuation } from './homeApi'
import { loadMyBots } from '../bots/botsApi'
import { loadCommunityCalendar, loadMySyncs, loadOwnedBuyLists } from '../community/communityApi'
import { listResearchPartners } from '../researchPartner/researchPartnerApi'
import { loadTransactions } from './homeApi'
import { TransactionsTable } from '../platformBots/RecordedPerformance'
import { useBotControls } from '../../ui/useBotControls'
import BotRow from '../../ui/BotRow'
import ActivityFeed from '../../ui/ActivityFeed'
import { EmergencyBanner, useEmergencyStop } from '../../ui/Safety'
import { PortfolioLists, PortfolioSchedule, PortfolioSyncs } from './PortfolioWorkspace'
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

/** The account workspace: investments, the bots that trade them, and what those bots have done. */
async function loadPortfolio(selectedPortfolioId) {
  const [accountResult, accountsResult] = await Promise.allSettled([
    get(selectedPortfolioId ? `/portfolios/${encodeURIComponent(selectedPortfolioId)}` : '/portfolios/paper-default'),
    get('/portfolios', { limit: 100 })
  ])
  const account = accountResult.status === 'fulfilled' ? accountResult.value : null
  const paper = account?.environment === 'internal_sim'
  const accounts = accountsResult.status === 'fulfilled' && Array.isArray(accountsResult.value) ? accountsResult.value.filter(p => p.environment === 'internal_sim') : []

  const [valuationResult, botsResult, listsResult, syncResult, calendarResult, transactionsResult, agentsResult] = await Promise.allSettled([
    paper ? get('/account/valuation', { portfolioId: account.id }) : Promise.reject(new Error('Select a paper account')), loadMyBots(), loadOwnedBuyLists(), loadMySyncs(), loadCommunityCalendar(), paper ? loadTransactions(null, account.id) : Promise.resolve({ items: [] }), listResearchPartners()
  ])
  const valuation = valuationResult.status === 'fulfilled'
    ? normalizeValuation(valuationResult.value) : null
  const mine = botsResult.status === 'fulfilled' ? botsResult.value : null
  const transactions = transactionsResult.status === 'fulfilled' ? transactionsResult.value?.items ?? [] : []
  const accountBotIds = new Set((mine?.myBots ?? []).filter(bot => bot.portfolioId === account?.id).map(bot => bot.id))
  const decisions = (mine?.decisions ?? []).filter(item => accountBotIds.has(item.botId))
  const represented = new Set(decisions.map(item => item.executionId).filter(Boolean))
  const recordedActivity = transactions.filter(row => !represented.has(row.id)).flatMap(row =>
    executionToItems(row, { hasCreatedEvent: false }).map(item => ({ ...item, title: `${row.sourceLabel} · ${item.title}`, botId: row.botId, botName: row.botName })))
  return {
    account: paper ? account : null, accounts,
    valuation,
    valuationError: valuationResult.status === 'rejected' ? 'Portfolio figures are temporarily unavailable.' : null,
    bots: mine?.myBots ?? [],
    botsError: mine ? mine.myBotsError : 'Your programs couldn’t be loaded.',
    decisions: [...decisions, ...recordedActivity].sort((a, b) => new Date(b.at ?? 0) - new Date(a.at ?? 0)),
    lists: listsResult.status === 'fulfilled' ? listsResult.value?.buyLists ?? [] : [],
    syncs: syncResult.status === 'fulfilled' ? syncResult.value?.syncs ?? [] : [],
    calendar: calendarResult.status === 'fulfilled' ? calendarResult.value : null,
    transactions,
    agents: agentsResult.status === 'fulfilled' && Array.isArray(agentsResult.value) ? agentsResult.value : []
  }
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

function Metric({ title, value }) {
  return <div className="tl-portfolio-metric">
    <dt>{title}</dt><dd className="tl-num">{value}</dd>
  </div>
}

export default function PortfolioPage() {
  const [params] = useSearchParams()
  const location = useLocation()
  const { stop, clear } = useEmergencyStop()
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  const [sort, setSort] = useState({ column: 'marketValue', direction: 'desc' })
  const [open, setOpen] = useState(null)
  const [showAllActivity, setShowAllActivity] = useState(false)
  const [showAllHoldings, setShowAllHoldings] = useState(false)
  const [selectedPortfolioId, setSelectedPortfolioId] = useState(params.get('portfolioId'))
  const [tradeSymbol, setTradeSymbol] = useState('')
  const [symbolInput, setSymbolInput] = useState('')
  const requestNumber = useRef(0)

  const load = useCallback(async () => {
    const request = ++requestNumber.current
    setState(current => ({ ...current, status: 'loading' }))
    try {
      const data = await loadPortfolio(selectedPortfolioId)
      if (request !== requestNumber.current) return
      setState({ status: 'ready', data, error: null })
    } catch (error) {
      if (request !== requestNumber.current) return
      setState({ status: 'error', data: null, error: error.message || 'Portfolio unavailable' })
    }
  }, [selectedPortfolioId])
  useEffect(() => { load(); return () => { requestNumber.current += 1 } }, [load])
  useEffect(() => {
    const holding = params.get('holding')
    if (holding) setOpen(holding.toUpperCase())
  }, [params])

  // Old /bots and /history links land on these sections.
  useEffect(() => {
    if (state.status !== 'ready' || !location.hash) return
    document.getElementById(location.hash.slice(1))?.scrollIntoView?.({ block: 'start' })
  }, [state.status, location.hash])

  const controls = useBotControls(fn => setState(current => current.data
    ? { ...current, data: { ...current.data, bots: fn(current.data.bots) } } : current))

  const data = state.data
  const v = data?.valuation
  const positions = v?.positions ?? []
  const sorted = useMemo(() => sortPortfolioPositions(positions, sort.column, sort.direction), [positions, sort])
  const hasReturns = v?.fillCount > 0 && v.totalPnl != null
  const chooseSort = column => setSort(current => ({
    column, direction: current.column === column && current.direction === 'desc' ? 'asc' : 'desc',
  }))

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
      <section className="tl-section" aria-label="Paper account and manual transactions">
        <label htmlFor="paper-account">Paper account</label>
        <select id="paper-account" className="field-input" value={selectedPortfolioId ?? data.account?.id ?? ''} onChange={event => {
          requestNumber.current += 1; setState({ status: 'loading', data: null, error: null }); setTradeSymbol(''); setSelectedPortfolioId(event.target.value)
        }}>
          {!data.account && <option value="">Account unavailable</option>}
          {[...new Map([...(data.account ? [data.account] : []), ...data.accounts].map(account => [account.id, account])).values()].map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
        </select>
        {data.account && <form className="tl-row" onSubmit={event => { event.preventDefault(); const symbol = symbolInput.trim().toUpperCase(); if (/^[A-Z][A-Z0-9.-]{0,19}$/.test(symbol)) setTradeSymbol(symbol) }}>
          <label htmlFor="paper-symbol">Stock symbol</label>
          <input id="paper-symbol" className="field-input" value={symbolInput} onChange={event => setSymbolInput(event.target.value)} placeholder="AAPL" required pattern="[A-Za-z][A-Za-z0-9.\-]{0,19}" />
          <button className="tl-btn tl-btn--primary" type="submit">New paper transaction</button>
        </form>}
        {tradeSymbol && data.account && <PaperOrderTicket symbol={tradeSymbol} portfolioId={data.account.id} onRecorded={load} onStatusChange={load} onClose={() => setTradeSymbol('')} />}
      </section>
      <section aria-labelledby="portfolio-balance-title" className="tl-portfolio-summary">
        <p className="tl-portfolio-overline" id="portfolio-balance-title">Paper account</p>
        <p className="tl-portfolio-valued-at">Account value</p>
        <div className="tl-portfolio-equity tl-num" data-testid="balance-equity">{v?.source !== 'none' && v?.equity != null ? money(v.equity) : '—'}</div>
        {hasReturns && <p className={`tl-portfolio-return ${tone(v.totalPnl)}`} data-testid="portfolio-total-pnl">
          {signedMoney(v.totalPnl)} ({signedPct(v.totalPnlPct)}) <span>total return</span>
        </p>}
        {v?.fillCount === 0 && v.source !== 'none' && <p className="tl-portfolio-no-trades" data-testid="portfolio-all-cash">
          All cash — no trades yet.
        </p>}
        {v?.pricesAsOf && v.fillCount > 0 && <p className="tl-portfolio-valued-at" data-testid="as-of">
          At the {sessionDate(v.pricesAsOf)} close
        </p>}
        {v?.equity == null && v?.unpricedSymbols?.length > 0 &&
          <p className="tl-portfolio-valued-at">Total unavailable because current prices are missing for {v.unpricedSymbols.join(', ')}.</p>}
        {data.valuationError && <p role="alert">{data.valuationError}</p>}
        {v?.source === 'none' && <p className="tl-portfolio-valued-at">
          No account balance is available. <Link to="/profile">Connect a paper account</Link>.
        </p>}
        {v && v.source !== 'none' && <dl className="tl-portfolio-metrics">
          <Metric title="Available cash" value={money(v.availableCash)} />
          <Metric title="Total return" value={hasReturns ? signedPct(v.totalPnlPct) : '0.00%'} />
        </dl>}
      </section>

      <section className="tl-section" id="activity" aria-labelledby="portfolio-activity-title">
        <div className="tl-section-head">
          <h2 className="tl-section-title" id="portfolio-activity-title">Recent activity</h2>
          {data.decisions.length > 5 && <button type="button" className="tl-btn tl-btn--quiet tl-btn--sm" onClick={() => setShowAllActivity(value => !value)}>{showAllActivity ? 'Show less' : 'View all'}</button>}
        </div>
        <ActivityFeed items={data.decisions} limit={showAllActivity ? data.decisions.length : 5} routine="summary" details={false} testId="decision-list" empty="Nothing has happened yet." />
      </section>

      <section className="tl-section" id="transactions" aria-labelledby="portfolio-transactions-title">
        <h2 className="tl-section-title" id="portfolio-transactions-title">Transactions</h2>
        <TransactionsTable
          transactions={(data.transactions ?? []).filter(row => Number(row.filledQuantity) > 0).map(row => ({
            id: row.id,
            session: String(row.filledAt || row.createdAt || '').slice(0, 10),
            side: String(row.side || '').toLowerCase(),
            symbol: row.symbol,
            quantity: row.filledQuantity ?? row.quantity,
            price: row.filledPrice,
            value: Number(row.filledQuantity ?? row.quantity) * Number(row.filledPrice),
            realizedPnl: row.pnl,
            sourceLabel: row.sourceLabel,
            sourceName: row.botName
          }))}
          emptyTitle="No transactions yet"
          emptyDescription="Buys and sells on this paper account are listed here."
        />
      </section>

      {v && v.source !== 'none' && <section className="tl-portfolio-investments" id="holdings" aria-labelledby="portfolio-holdings-title">
        <div className="tl-section-head">
          <h2 className="tl-section-title" id="portfolio-holdings-title">Holdings{positions.length > 0 && <span className="tl-count">{positions.length}</span>}</h2>
          {positions.length > 5 && <button type="button" className="tl-btn tl-btn--quiet tl-btn--sm" onClick={() => setShowAllHoldings(value => !value)}>{showAllHoldings ? 'Show less' : 'View all'}</button>}
        </div>
        <div className="tl-portfolio-table-wrap">
          <table className="tl-portfolio-table" data-testid="holdings-table">
            <thead><tr>{COLUMNS.map(col => <th key={col.id}
              scope="col" aria-sort={sort.column === col.id ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
              className={`${col.numeric ? 'is-numeric' : ''}${col.detail ? ' is-detail' : ''}`}>
              <button type="button" onClick={() => chooseSort(col.id)}
                aria-label={`Sort by ${col.label}`}>
                {col.label}<span aria-hidden="true" className="tl-portfolio-sort-mark">
                  {sort.column === col.id ? (sort.direction === 'asc' ? '↑' : '↓') : '↕'}
                </span>
              </button>
            </th>)}</tr></thead>
            <tbody>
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
                      <button type="button" className="tl-btn tl-btn--secondary" onClick={() => { setSymbolInput(p.symbol); setTradeSymbol(p.symbol); document.getElementById('paper-symbol')?.scrollIntoView({ block: 'center' }) }}>Trade {p.symbol} in paper account</button>
                      <HoldingDetail portfolioId={data.account?.id} position={p} bots={data.bots} busy={controls.busy} onToggleBot={controls.toggle} />
                    </div>
                  </td></tr>}
                </Fragment>
              })}
            </tbody>
          </table>
        </div>
      </section>}
      <PortfolioSyncs syncs={data.syncs} />
      <PortfolioSchedule calendar={data.calendar} />

      <section className="tl-section" id="bots" aria-labelledby="portfolio-bots-title" data-testid="portfolio-bots">
        <div className="tl-section-head">
          <h2 className="tl-section-title" id="portfolio-bots-title">My Programs{(data.bots.length + data.agents.length) > 0 && <span className="tl-count">{data.bots.length + data.agents.length}</span>}</h2>
          <Link to="/bots/new" className="tl-btn tl-btn--primary">Add program</Link>
        </div>
        {data.botsError
          ? <div className="tl-notice tl-notice--error" role="alert" style={{ marginTop: 16 }}>{data.botsError}</div>
          : data.bots.length === 0 && data.agents.length === 0
            ? <div className="tl-portfolio-bots-empty"><p>No programs yet.</p><Link to="/profiles?group=rules" className="tl-btn tl-btn--secondary tl-btn--sm">Browse rules</Link></div>
            : <ul className="tl-list tl-machine-list">
              {data.agents.map(agent => (
                <li key={agent.id} data-testid="agent-program">
                  <Link to={`/research-partners/${agent.id}`}>{agent.name}</Link>
                  <span className="tl-small tl-muted"> Agent</span>
                </li>
              ))}
              {data.bots.map(b => <BotRow key={b.id} bot={b} busy={Boolean(controls.busy[b.id])} error={controls.errors[b.id]} onToggle={controls.toggle} from="portfolio" />)}
            </ul>}
      </section>
      <PortfolioLists lists={data.lists} />

      <p className="tl-portfolio-disclaimer">
        {v?.simulated ? 'Simulated account · Not a real-money brokerage balance.' :
          'Balances and prices are provided by your connected account.'}
      </p>
    </>}
  </main>
}
