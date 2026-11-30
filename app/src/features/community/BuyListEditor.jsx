import { useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import StockSelector from '../bots/builder/StockSelector'
import { moneyWhole } from '../../ui/format'
import { createBuyList, publishBuyList, updateBuyList } from './communityApi'
import SmartBack, { backTarget } from '../../ui/SmartBack'
import './community.css'

const LIST_LABEL = { buy: 'Buy List', sell: 'Sell List', trade: 'Trade List' }

function totalOf(lines) {
  return lines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0)
}

function sideFor(kind, line) {
  if (kind === 'sell') return 'sell'
  if (kind === 'buy') return 'buy'
  return line.side === 'sell' ? 'sell' : 'buy'
}

export default function BuyListEditor({ initial = null, publisherKind = 'member', profileId = null }) {
  const navigate = useNavigate()
  const location = useLocation()
  const back = backTarget(location, { href: '/profiles?group=lists', label: 'Community' })
  const [listId, setListId] = useState(initial?.id ?? null)
  const [revision, setRevision] = useState(initial?.revision ?? 0)
  const [name, setName] = useState(initial?.name ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [listKind, setListKind] = useState(initial?.listKind ?? 'buy')
  const [lines, setLines] = useState(initial?.lines ?? [])
  const [previewing, setPreviewing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const total = useMemo(() => totalOf(lines), [lines])

  const addStock = stock => {
    if (!stock?.symbol || lines.some(line => line.symbol === stock.symbol)) return
    setLines(current => [...current, { symbol: stock.symbol, name: stock.name, amount: '', side: listKind === 'sell' ? 'sell' : 'buy' }])
  }

  const payload = () => ({
    expectedRevision: revision,
    name,
    description,
    listKind,
    publisherKind,
    profileId,
    sourceKind: 'proposal',
    lines: lines.map(line => ({ symbol: line.symbol, side: sideFor(listKind, line), amount: String(line.amount || '0') }))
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
    <main className="tl-page tl-add" data-testid="buy-list-editor">
      <SmartBack href={back.href} label={back.label} />
      <header className="tl-add__heading">
        <h1>{listId ? `Edit ${LIST_LABEL[listKind]}` : 'New list'}</h1>
      </header>
      <p className="tl-add__lead">A proposal. Publishing it does not place an order.</p>
      <div className="tl-segment" role="group" aria-label="List type">
        {Object.entries(LIST_LABEL).map(([kind, label]) => (
          <button key={kind} type="button" aria-pressed={listKind === kind} onClick={() => setListKind(kind)}>{label}</button>
        ))}
      </div>
      <p className="tl-small tl-muted">{listKind === 'sell' ? 'A sale can fill only up to shares a paper account already holds.' : listKind === 'trade' ? 'Purchases use available virtual cash. Sales use shares already held.' : 'A purchase can fill only up to available virtual cash.'}</p>
      <label className="tl-studio-field">Name
        <input value={name} onChange={event => setName(event.target.value)} />
      </label>
      <label className="tl-studio-field">Description
        <textarea value={description} onChange={event => setDescription(event.target.value)} />
      </label>
      <StockSelector
        label="Add a stock"
        note=""
        selected={lines.map(line => line.symbol)}
        onPick={item => addStock({
          symbol: String(item.ticker || item.symbol || item.tkr || '').toUpperCase(),
          name: item.name || item.companyName || item.company_name || '',
          amount: '',
          side: listKind === 'sell' ? 'sell' : 'buy'
        })}
      />
      <ul data-testid="buy-list-lines">
        {lines.map(line => (
          <li key={line.symbol}>
            <strong>{line.symbol}</strong>
            <span>{line.name}</span>
            {listKind === 'trade' && (
              <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" onClick={() => setLines(current => current.map(item => item.symbol === line.symbol ? { ...item, side: item.side === 'sell' ? 'buy' : 'sell' } : item))}>
                {sideFor(listKind, line) === 'sell' ? 'Sell' : 'Buy'}
              </button>
            )}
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
      <div className="tl-add__actions">
        <button type="button" className="tl-btn tl-btn--secondary" disabled={busy} onClick={save}>Save draft</button>
        <button type="button" className="tl-btn tl-btn--secondary" onClick={() => setPreviewing(value => !value)}>{previewing ? 'Hide preview' : 'Preview'}</button>
        <button type="button" className="tl-btn tl-btn--primary" disabled={busy} onClick={publish}>Publish</button>
      </div>
      {previewing && (
        <section data-testid="buy-list-preview">
          <h2>{name || 'Untitled'}</h2>
          {description && <p>{description}</p>}
          <ul>
            {lines.map(line => <li key={line.symbol}>{sideFor(listKind, line) === 'sell' ? 'Sell' : 'Buy'} {line.symbol} · {moneyWhole(Number(line.amount) || 0)}</li>)}
          </ul>
          <p>Proposed total {moneyWhole(total)}. This preview is not a holding.</p>
        </section>
      )}
    </main>
  )
}
