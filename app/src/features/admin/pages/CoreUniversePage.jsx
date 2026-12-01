import { useEffect, useState } from 'react'
import { fetchCoreSecurities } from '../../../api/adminClient'

export default function CoreUniversePage() {
  const [items, setItems] = useState([])
  const [status, setStatus] = useState('loading')

  useEffect(() => {
    let live = true
    fetchCoreSecurities()
      .then(data => { if (live) { setItems(data.items || []); setStatus('ready') } })
      .catch(() => { if (live) setStatus('error') })
    return () => { live = false }
  }, [])

  return (
    <section aria-label="Core universe">
      <h1>Core universe</h1>
      {status === 'loading' && <p role="status">Loading securities…</p>}
      {status === 'error' && <p role="alert">Core universe is unavailable.</p>}
      {status === 'ready' && (
        <table>
          <thead>
            <tr><th>Symbol</th><th>Name</th><th>Kind</th><th>Paper</th></tr>
          </thead>
          <tbody>
            {items.map(item => (
              <tr key={item.symbol}>
                <td>{item.symbol}</td>
                <td>{item.name}</td>
                <td>{item.kind === 'etf' ? 'Index ETF' : 'Stock'}</td>
                <td>{item.paperTradable ? 'Yes' : 'No'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
