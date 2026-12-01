import { useCallback, useEffect, useState } from 'react'
import {
  addCoreSecurity,
  fetchCoreSecurities,
  removeCoreSecurity,
  reorderCoreSecurities
} from '../../../api/adminClient'

function move(items, index, delta) {
  const next = items.slice()
  const target = index + delta
  const [row] = next.splice(index, 1)
  next.splice(target, 0, row)
  return next
}

export default function CoreUniversePage() {
  const [items, setItems] = useState([])
  const [symbol, setSymbol] = useState('')
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')

  const load = useCallback(() => {
    setStatus('loading')
    return fetchCoreSecurities()
      .then(data => { setItems(data.items || []); setStatus('ready') })
      .catch(() => setStatus('error'))
  }, [])

  useEffect(() => { load() }, [load])

  const reorder = async next => {
    const previous = items
    setItems(next)
    try {
      const data = await reorderCoreSecurities(next.map(item => item.symbol))
      setItems(data.items || next)
    } catch (err) {
      setItems(previous)
      setError(err.serverMessage || 'Could not save the order')
    }
  }

  const add = async event => {
    event.preventDefault()
    setError('')
    try {
      await addCoreSecurity(symbol)
      setSymbol('')
      await load()
    } catch (err) {
      setError(err.serverMessage || 'Could not add that security')
    }
  }

  const remove = async item => {
    setError('')
    try {
      await removeCoreSecurity(item.symbol)
      await load()
    } catch (err) {
      setError(err.serverMessage || 'Could not remove that security')
    }
  }

  return (
    <section aria-label="Core universe">
      <h1>Core universe</h1>
      <form onSubmit={add}>
        <label>
          Symbol
          <input value={symbol} onChange={event => setSymbol(event.target.value.toUpperCase())} />
        </label>
        <button type="submit" disabled={!symbol.trim()}>Add</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {status === 'loading' && <p role="status">Loading securities…</p>}
      {status === 'error' && <p role="alert">Core universe is unavailable.</p>}
      {status === 'ready' && (
        <table>
          <thead>
            <tr><th>Order</th><th>Symbol</th><th>Name</th><th>Kind</th><th>Paper</th><th></th></tr>
          </thead>
          <tbody>
            {items.map((item, index) => (
              <tr key={item.symbol}>
                <td>
                  <button type="button" disabled={index === 0} onClick={() => reorder(move(items, index, -1))}>Up</button>
                  <button type="button" disabled={index === items.length - 1} onClick={() => reorder(move(items, index, 1))}>Down</button>
                </td>
                <td>{item.symbol}</td>
                <td>{item.name}</td>
                <td>{item.kind === 'etf' ? 'Index ETF' : 'Stock'}</td>
                <td>{item.paperTradable ? 'Yes' : 'No'}</td>
                <td><button type="button" onClick={() => remove(item)}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
