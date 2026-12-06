import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { get } from '../../api/client'
import { normalizeValuation } from '../home/homeApi'
import { useAuth } from '../../app/AuthProvider'
import { authPath, locationPath } from '../../app/authDestination'
import { money, moneyWhole, sessionDate, shares } from '../../ui/format'
import { loadPublishedBuyList, loadSavedLists, savePublishedList, unsavePublishedList } from './communityApi'
import { companyName, previewLines, withWeights } from './listPreview'
import { listPath, profilePath } from './paths'
import './list-detail.css'

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).slice(0, 2)
  return parts.map(part => part[0]?.toUpperCase() || '').join('') || '•'
}

function Direction({ side }) {
  const sell = side === 'sell'
  return <span className={sell ? 'tl-neg' : 'tl-pos'}>{sell ? 'Sell' : 'Buy'}</span>
}

export default function PublishedListPage() {
  const params = useParams()
  const id = params.listSlug || params.id
  const location = useLocation()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [state, setState] = useState({ status: 'loading' })
  const [saved, setSaved] = useState(false)
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    Promise.all([
      loadPublishedBuyList(id),
      user ? get('/account/valuation').then(normalizeValuation).catch(() => null) : Promise.resolve(null),
      user ? loadSavedLists().catch(() => ({ buyLists: [] })) : Promise.resolve({ buyLists: [] })
    ]).then(([list, valuation, savedLists]) => {
      if (!active) return
      setSaved((savedLists.buyLists ?? []).some(row => row.id === list.id))
      setState({ status: 'ready', list, valuation })
    }).catch(err => {
      if (active) setState({ status: 'error', error: err.serverMessage || err.message })
    })
    return () => { active = false }
  }, [id, user])

  useEffect(() => {
    if (state.status !== 'ready') return
    const canonical = listPath(state.list)
    if (canonical && location.pathname !== canonical) navigate(canonical, { replace: true })
  }, [state, location.pathname, navigate])

  if (state.status === 'loading') return <main className="tl-page"><p role="status">Loading list…</p></main>
  if (state.status === 'error') return <main className="tl-page"><p role="alert">{state.error}</p></main>

  const list = state.list
  const lines = withWeights(list.lines ?? [])
  const total = lines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0)
  const valuation = state.valuation
  const cash = valuation ? (valuation.availableCash ?? valuation.cash) : null
  const recorded = list.recorded ?? []

  const requireSignIn = () => {
    if (user) return true
    navigate(authPath(locationPath(location)))
    return false
  }

  const runPreview = () => {
    if (!requireSignIn()) return
    setPreview(previewLines(lines, {
      cash,
      positions: valuation ? valuation.positions : [],
      orderCap: list.orderCap
    }))
  }

  const toggleSave = async () => {
    if (!requireSignIn()) return
    setBusy(true)
    try {
      if (saved) await unsavePublishedList(id)
      else await savePublishedList(id)
      setSaved(current => !current)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="tl-page tl-list-detail" data-testid="published-list">
      <h1 className="tl-list-title">{list.name}</h1>
      <div className="tl-list-by">
        <span className="tl-list-avatar" aria-hidden="true">{initials(list.author)}</span>
        {list.authorHandle
          ? <Link to={profilePath(list.authorHandle)}>{list.author}</Link>
          : <span>{list.author}</span>}
        <span>{list.publishedAt ? sessionDate(list.publishedAt, { year: true }) : '—'}</span>
      </div>
      <div className="tl-list-layout">
        <div className="tl-list-main">
          <section className="tl-studio-card" aria-label="Proposed securities">
            <table className="tl-list-table">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Company</th>
                  <th>Direction</th>
                  <th className="is-num">Amount</th>
                  <th className="is-num">Allocation</th>
                </tr>
              </thead>
              <tbody>
                {lines.map(line => (
                  <tr key={`${line.side}-${line.symbol}`}>
                    <td>{line.symbol}</td>
                    <td>{companyName(line.symbol)}</td>
                    <td><Direction side={line.side} /></td>
                    <td className="is-num">{money(line.amount)}</td>
                    <td className="is-num">{line.weight}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="tl-list-total"><span>Total</span><span>{money(total)}</span></p>
          </section>
          <section className="tl-studio-card" aria-label="Recorded paper transactions">
            <h2>Recorded</h2>
            <table className="tl-list-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Symbol</th>
                  <th>Direction</th>
                  <th className="is-num">Quantity</th>
                  <th className="is-num">Price</th>
                </tr>
              </thead>
              <tbody>
                {recorded.length === 0 ? (
                  <tr><td colSpan={5}>No recorded paper transactions.</td></tr>
                ) : recorded.map(fill => (
                  <tr key={`${fill.simSession}-${fill.ticker}-${fill.direction}`}>
                    <td>{fill.simSession ? sessionDate(fill.simSession, { year: true }) : '—'}</td>
                    <td>{fill.ticker}</td>
                    <td><Direction side={fill.direction} /></td>
                    <td className="is-num">{shares(fill.filledQuantity)}</td>
                    <td className="is-num">{money(fill.filledPrice)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
        <aside className="tl-studio-card tl-list-preview" aria-label="Paper account preview">
          <h2>Paper account</h2>
          <dl className="tl-list-stat"><dt>Available cash</dt><dd>{cash == null ? '—' : money(cash)}</dd></dl>
          <dl className="tl-list-stat"><dt>Order limit</dt><dd>{moneyWhole(list.orderCap)}</dd></dl>
          <button type="button" className="tl-btn tl-btn--primary tl-list-action" onClick={runPreview}>Preview List</button>
          <button type="button" className="tl-btn tl-btn--secondary tl-list-action" disabled={busy} onClick={toggleSave}>{busy ? 'Saving…' : saved ? 'Unsave' : 'Save List'}</button>
          {preview && (
            <ul className="tl-list-preview-lines">
              {preview.map(line => (
                <li key={`${line.side}-${line.symbol}`}>
                  <span>{line.symbol} <Direction side={line.side} /></span>
                  <span>{money(line.amount)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="tl-list-disclosure">Simulated. Preview does not place an order.</p>
        </aside>
      </div>
    </main>
  )
}
