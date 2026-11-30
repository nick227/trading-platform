import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { get } from '../../api/client'
import { normalizeValuation } from '../home/homeApi'
import { useAuth } from '../../app/AuthProvider'
import { PageIdentity } from '../../components/content/ContentBlocks'
import { moneyWhole, sessionDate } from '../../ui/format'
import { loadPublishedBuyList } from './communityApi'

const ORDER_CAP = 2000

function coverage(line, valuation) {
  if (!valuation || valuation.source === 'none') return 'Sign in to a paper account to check this against your own holdings.'
  if (line.side === 'sell') {
    const held = (valuation.positions ?? []).find(position => position.symbol === line.symbol)
    if (!held || Number(held.quantity) < 1) return 'You do not hold this security, so this sale cannot fill.'
    const room = Math.min(Number(line.amount) || 0, Number(held.marketValue) || 0, ORDER_CAP)
    return `You hold ${held.quantity} shares. A sale can use up to ${moneyWhole(room)}.`
  }
  const cash = Number(valuation.cash) || 0
  if (cash <= 0) return 'No available cash for this purchase.'
  return `Available cash can cover up to ${moneyWhole(Math.min(Number(line.amount) || 0, cash, ORDER_CAP))}.`
}

export default function PublishedListPage() {
  const { id } = useParams()
  const { user } = useAuth()
  const [state, setState] = useState({ status: 'loading', list: null, valuation: null })

  useEffect(() => {
    let active = true
    Promise.all([
      loadPublishedBuyList(id),
      user ? get('/account/valuation').then(normalizeValuation).catch(() => null) : Promise.resolve(null)
    ]).then(([list, valuation]) => {
      if (active) setState({ status: 'ready', list, valuation })
    }).catch(err => {
      if (active) setState({ status: 'error', error: err.serverMessage || err.message })
    })
    return () => { active = false }
  }, [id, user])

  if (state.status === 'loading') return <main className="tl-page"><p role="status">Loading list…</p></main>
  if (state.status === 'error') return <main className="tl-page"><p role="alert">{state.error}</p></main>
  const list = state.list
  return (
    <main className="tl-page" data-testid="published-list">
      <PageIdentity title={list.name} description={list.listLabel} />
      <p>{list.author}{list.authorHandle ? <> · <Link to={`/u/${encodeURIComponent(list.authorHandle)}`}>@{list.authorHandle}</Link></> : null}</p>
      <p className="tl-small tl-muted">Published {list.publishedAt ? sessionDate(list.publishedAt) : '—'}</p>
      {list.description && <p>{list.description}</p>}
      <ul>
        {list.lines.map(line => (
          <li key={`${line.side}-${line.symbol}`}>
            {line.side === 'sell' ? 'Sell' : 'Buy'} {line.symbol} · {moneyWhole(line.amount)}
            {user && <span className="tl-small tl-muted"> {coverage(line, state.valuation)}</span>}
          </li>
        ))}
      </ul>
      <p>Proposed total {moneyWhole(list.total)}</p>
      <section>
        <h2 className="tl-content-subheading">Simulated results</h2>
        <p className="tl-small tl-muted">Attributed to published version {list.publicationId}. Separate from the proposal.</p>
        {(list.recorded ?? []).length === 0 ? <p>No simulated results for this version.</p> : (
          <ul>
            {list.recorded.map(fill => (
              <li key={`${fill.ticker}-${fill.direction}`}>{fill.direction === 'sell' ? 'Sold' : 'Bought'} {fill.filledQuantity} {fill.ticker} at {moneyWhole(fill.filledPrice)}{fill.simSession ? ` · ${sessionDate(fill.simSession)}` : ''}</li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
