import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { get } from '../../api/client'
import { normalizeValuation } from '../home/homeApi'
import { useAuth } from '../../app/AuthProvider'
import { ContentSection, PageIdentity } from '../../components/content/ContentBlocks'
import ListProposal from './relationship/ListProposal'
import { moneyWhole, sessionDate } from '../../ui/format'
import { loadPublishedBuyList } from './communityApi'

function accountNote(valuation) {
  if (!valuation || valuation.source === 'none') return 'A paper account is required before this list can be checked against your cash and shares.'
  return `Your paper account has ${moneyWhole(valuation.cash)} available. Purchases stop at that cash. Sales stop at shares you already hold. Reviewing this list does not place a trade.`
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
      <ContentSection title="Proposal" description="Dollars are the author's amounts. A percent is that line's share of the purchases, or of the sales.">
        <ListProposal lines={list.lines} />
      </ContentSection>
      <ContentSection title="On your paper account">
        <p>{user ? accountNote(state.valuation) : 'Sign in to see this on your paper account.'}</p>
      </ContentSection>
      <section>
        <h2 className="tl-content-subheading">Recorded</h2>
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
