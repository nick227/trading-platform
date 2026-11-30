import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { PageIdentity } from '../../components/content/ContentBlocks'
import SearchableDropdown from '../orders/components/SearchableDropdown'
import { POPULAR_TICKERS, SITE_PICKS } from '../assets/constants'
import { moneyWhole } from '../../ui/format'
import { createBuyList, publishBuyList, updateBuyList } from './communityApi'

const CATALOG = [...POPULAR_TICKERS, ...SITE_PICKS]
  .filter(item => !['BTC-USD', 'ETH-USD', 'VIX', 'DXY'].includes(item.ticker))
  .map(item => ({ symbol: item.ticker, name: item.name, price: null, change: null }))

function totalOf(lines) {
  return lines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0)
}

export default function BuyListEditor({ initial = null, publisherKind = 'member', profileId = null }) {
  const navigate = useNavigate()
  const [listId, setListId] = useState(initial?.id ?? null)
  const [revision, setRevision] = useState(initial?.revision ?? 0)
  const [name, setName] = useState(initial?.name ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [lines, setLines] = useState(initial?.lines ?? [])
  const [previewing, setPreviewing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const total = useMemo(() => totalOf(lines), [lines])

  const addStock = stock => {
    if (!stock?.symbol || lines.some(line => line.symbol === stock.symbol)) return
    setLines(current => [...current, { symbol: stock.symbol, name: stock.name, amount: '' }])
  }

  const payload = () => ({
    expectedRevision: revision,
    name,
    description,
    publisherKind,
    profileId,
    sourceKind: 'proposal',
    lines: lines.map(line => ({ symbol: line.symbol, amount: String(line.amount || '0') }))
  })

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const saved = listId
        ? await updateBuyList(listId, payload())
        : await createBuyList(payload())
      setListId(saved.id)
      setRevision(saved.revision)
      setNotice('Draft saved.')
      if (!initial?.id) navigate(`/buy-lists/${saved.id}`, { replace: true })
      return saved
    } catch (err) {
      setError(err.serverMessage || err.message || 'The draft could not be saved.')
      return null
    } finally {
      setBusy(false)
    }
  }

  const publish = async () => {
    const saved = await save()
    if (!saved) return
    setBusy(true)
    try {
      const published = await publishBuyList(saved.id, { expectedRevision: saved.revision })
      setRevision(published.revision)
      setNotice('Published. The published version stays fixed if you edit the draft again.')
    } catch (err) {
      setError(err.serverMessage || err.message || 'The list could not be published.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="tl-page" data-testid="buy-list-editor">
      <PageIdentity title={listId ? 'Edit Buy List' : 'Create Buy List'} description="A proposal. It is not a record of holdings." />
      <label className="tl-studio-field">Name
        <input value={name} onChange={event => setName(event.target.value)} />
      </label>
      <label className="tl-studio-field">Description
        <textarea value={description} onChange={event => setDescription(event.target.value)} />
      </label>
      <SearchableDropdown stocks={CATALOG} onSelect={addStock} placeholder="Search for a stock" />
      <ul data-testid="buy-list-lines">
        {lines.map(line => (
          <li key={line.symbol}>
            <strong>{line.symbol}</strong>
            <span>{line.name}</span>
            <label>Amount
              <input
                inputMode="decimal"
                value={line.amount}
                onChange={event => setLines(current => current.map(item => item.symbol === line.symbol ? { ...item, amount: event.target.value } : item))}
              />
            </label>
            <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" onClick={() => setLines(current => current.filter(item => item.symbol !== line.symbol))}>Remove</button>
          </li>
        ))}
      </ul>
      <p data-testid="buy-list-total">Total {moneyWhole(total)}</p>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <div>
        <button type="button" className="tl-btn tl-btn--secondary" disabled={busy} onClick={save}>Save draft</button>
        <button type="button" className="tl-btn tl-btn--secondary" onClick={() => setPreviewing(value => !value)}>Preview</button>
        <button type="button" className="tl-btn" disabled={busy} onClick={publish}>Publish</button>
      </div>
      {previewing && (
        <section data-testid="buy-list-preview">
          <h2>{name || 'Untitled'}</h2>
          {description && <p>{description}</p>}
          <ul>
            {lines.map(line => <li key={line.symbol}>{line.symbol} · {moneyWhole(Number(line.amount) || 0)}</li>)}
          </ul>
          <p>Proposed total {moneyWhole(total)}. This preview is not a holding.</p>
        </section>
      )}
    </main>
  )
}
