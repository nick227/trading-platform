import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { groupTrades, ResearchLine } from '../../ui/ActivityFeed'
import { dateTime, money, sessionDate, shares } from '../../ui/format'
import { loadTransactions } from './homeApi'

export default function PortfolioTransactions({ decisions, bots, refreshKey }) {
  const [page, setPage] = useState({ items: [], hasMore: false })
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState(null)
  useEffect(() => {
    let live = true
    setBusy(true)
    setError(null)
    loadTransactions().then(result => { if (live) setPage(result) })
      .catch(() => { if (live) setError('Transactions couldn’t be loaded. Try again.') })
      .finally(() => { if (live) setBusy(false) })
    return () => { live = false }
  }, [refreshKey])

  const rows = useMemo(() => {
    const grouped = groupTrades(decisions)
    const context = new Map(grouped.filter(row => row.executionId).map(row => [row.executionId, row]))
    const trades = page.items.map(execution => ({
      ...context.get(execution.id), id: `execution:${execution.id}`, execution,
      botId: execution.botId, at: execution.filledAt ?? execution.createdAt,
    }))
    const events = grouped.filter(row => !row.executionId &&
      (!['evaluation', 'skip'].includes(row.category) || row.research || row.aiDecisions?.length))
    return [...trades, ...events].sort((a, b) => new Date(b.at ?? 0) - new Date(a.at ?? 0))
  }, [page.items, decisions])

  async function more() {
    setBusy(true)
    setError(null)
    try {
      const result = await loadTransactions(page.nextCursor)
      setPage(current => ({ ...result, items: [...new Map([...current.items, ...result.items].map(item => [item.id, item])).values()] }))
    } catch { setError('Transactions couldn’t be loaded. Try again.') }
    finally { setBusy(false) }
  }

  return <section className="tl-section" id="transactions" aria-labelledby="portfolio-transactions-title">
    <div className="tl-section-head"><h2 className="tl-section-title" id="portfolio-transactions-title">Transactions</h2></div>
    {error && <p role="alert">{error} <button className="tl-link-btn" onClick={more} disabled={busy}>Retry</button></p>}
    {busy && <p role="status">Loading transactions…</p>}
    {!busy && !error && rows.length === 0 && <p className="tl-feed-empty">No transactions or decisions yet.</p>}
    {rows.length > 0 && <div className="tl-portfolio-table-wrap"><table className="tl-portfolio-table" data-testid="portfolio-transactions">
      <thead><tr>{['Date', 'Bot', 'Action', 'Shares', 'Price', 'Value', 'Status', 'Reason'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => {
        const x = row.execution
        const bot = bots.find(bot => bot.id === row.botId)
        const quantity = x?.filledQuantity > 0 ? x.filledQuantity : x?.quantity
        const price = x?.filledQuantity > 0 ? x.filledPrice : null
        const reasons = [...new Set([...(row.steps ?? []).filter(step => step.category !== 'fill' && step.category !== 'order').map(step => step.explanation || step.title), row.explanation, x?.refusalReason, x?.cancelReason].filter(Boolean))]
        return <tr key={`${row.botId ?? ''}:${row.id}`}>
          <td>{x?.replaySession ? <>{sessionDate(x.replaySession, { year: true })}<span className="tl-sub">{x.simKind === 'daily' ? 'Simulated close' : 'Historical replay'}</span></> : dateTime(row.at)}</td>
          <td>{row.botId ? <Link to={`/bots/${row.botId}`}>{bot?.name ?? row.botName ?? 'Bot'}</Link> : 'Manual'}</td>
          <td>{x ? `${x.side === 'sell' ? 'Sell' : x.side === 'buy' ? 'Buy' : 'Order'} ${x.symbol ?? ''}` : row.title}</td>
          <td className="tl-num">{quantity != null ? shares(quantity) : '—'}</td>
          <td className="tl-num">{price != null ? money(price) : '—'}</td>
          <td className="tl-num">{price != null && quantity != null ? money(price * quantity) : '—'}</td>
          <td>{x ? (x.status ?? 'Unknown').replace(/_/g, ' ') : 'No trade'}</td>
          <td>{reasons.join(' · ') || '—'}<ResearchLine research={row.research} />
            {row.aiDecisions?.map((decision, index) => <p key={index}>{decision.symbol} · {decision.action}{decision.thesis ? ` — ${decision.thesis}` : ''}</p>)}
          </td>
        </tr>
      })}</tbody>
    </table></div>}
    {page.hasMore && <button className="tl-btn tl-btn--sm" disabled={busy} onClick={more}>Load more transactions</button>}
  </section>
}
