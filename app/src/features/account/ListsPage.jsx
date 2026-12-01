import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { loadOwnedBuyLists } from '../community/communityApi'
import { moneyWhole, sessionDate } from '../../ui/format'
import { listPath } from '../community/paths'

const KIND = { buy: 'Buy List', sell: 'Sell List', trade: 'Trade List' }

function usage(list) {
  const kind = KIND[list.listKind] || 'Buy List'
  if (list.status === 'published') {
    const when = list.publishedAt ? ` ${sessionDate(list.publishedAt)}` : ''
    return `${kind} · Published${when} · ${moneyWhole(list.total)}`
  }
  return `${kind} · Draft · ${moneyWhole(list.total)}`
}

/** Drafts and published lists. Creating and editing stay on the list editor. */
export default function ListsPage() {
  const [state, setState] = useState({ status: 'loading', lists: [], error: null })
  const load = useCallback(async () => {
    setState(current => ({ ...current, status: 'loading' }))
    try {
      const data = await loadOwnedBuyLists()
      setState({ status: 'ready', lists: data?.buyLists ?? [], error: null })
    } catch (error) {
      setState({ status: 'error', lists: [], error: error.serverMessage || error.message || 'Lists couldn’t be loaded.' })
    }
  }, [])
  useEffect(() => { load() }, [load])

  return (
    <main className="tl-page" data-testid="lists-page">
      <header className="tl-portfolio-header">
        <h1>Lists{state.lists.length > 0 && <span className="tl-count">{state.lists.length}</span>}</h1>
        <Link to="/buy-lists/new" state={{ from: { href: '/profile/lists', label: 'Lists' } }} className="tl-btn tl-btn--primary tl-btn--sm">New list</Link>
      </header>
      <p className="tl-muted">Buy, sell, and trade lists you draft or publish.</p>
      {state.status === 'loading' && <p role="status">Loading lists…</p>}
      {state.error && <div className="tl-notice tl-notice--error" role="alert">{state.error}</div>}
      {state.status === 'ready' && state.lists.length === 0 && <p>No lists yet.</p>}
      {state.lists.length > 0 && (
        <ul className="tl-list">
          {state.lists.map(list => (
            <li key={list.id}>
              <Link to={`/buy-lists/${list.id}`} state={{ from: { href: '/profile/lists', label: 'Lists' } }}>{list.name}</Link>
              <span className="tl-small tl-muted"> {usage(list)}</span>
              {list.status === 'published' && <> <Link to={listPath(list)}>On the site</Link></>}
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
