import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { money, signedPct, tone } from '../../ui/format'
import { rowChange, rowName, rowPrice, rowSymbol } from '../assets/directoryModel'

const COLUMNS = [
  { key: 'symbol', label: 'Symbol', numeric: false },
  { key: 'name', label: 'Company', numeric: false },
  { key: 'price', label: 'Price', numeric: true },
  { key: 'change', label: 'Today', numeric: true }
]

function valueFor(row, quote, key) {
  if (key === 'symbol') return rowSymbol(row)
  if (key === 'name') return rowName(row)
  if (key === 'price') return rowPrice(row, quote)
  return rowChange(row, quote)
}

export default function StockDiscoveryPanel({
  rows = [],
  sectors = [],
  sector = 'all',
  onSector,
  quotes = {},
  status = 'ready',
  onOpen
}) {
  const [sort, setSort] = useState({ key: 'symbol', dir: 'asc' })
  const sorted = useMemo(() => {
    const sign = sort.dir === 'desc' ? -1 : 1
    return rows.slice().sort((a, b) => {
      const av = valueFor(a, quotes[rowSymbol(a)], sort.key)
      const bv = valueFor(b, quotes[rowSymbol(b)], sort.key)
      if (typeof av === 'number' || typeof bv === 'number') {
        return sign * ((Number.isFinite(av) ? av : -Infinity) - (Number.isFinite(bv) ? bv : -Infinity))
      }
      return sign * String(av).localeCompare(String(bv))
    })
  }, [rows, quotes, sort])

  const toggle = key => setSort(prev => (
    prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'name' || key === 'symbol' ? 'asc' : 'desc' }
  ))

  return (
    <section aria-label="Stocks" data-testid="ai-stock-discovery">
      <div className="tl-segment" role="tablist" aria-label="Sector">
        <button type="button" role="tab" aria-selected={sector === 'all'} onClick={() => onSector?.('all')}>All</button>
        {sectors.map(item => (
          <button key={item.sector} type="button" role="tab" aria-selected={sector === item.sector} onClick={() => onSector?.(item.sector)}>
            {item.sector}
          </button>
        ))}
      </div>

      {status === 'loading' && <p role="status">Loading stocks…</p>}
      {status === 'error' && <p role="alert">Stock search is unavailable.</p>}
      {status === 'ready' && sorted.length === 0 && <p data-testid="stocks-empty">No matching stocks.</p>}
      {status === 'ready' && sorted.length > 0 && (
        <div className="tl-stocks-table-wrap">
          <table className="tl-stocks-table" data-testid="stocks-table">
            <thead>
              <tr>
                {COLUMNS.map(column => (
                  <th key={column.key} scope="col" className={column.numeric ? 'is-numeric' : ''} aria-sort={sort.key === column.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <button type="button" onClick={() => toggle(column.key)}>{column.label}</button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map(row => {
                const symbol = rowSymbol(row)
                const quote = quotes[symbol]
                const change = rowChange(row, quote)
                return (
                  <tr key={symbol || rowName(row)} data-testid={symbol ? `stock-row-${symbol}` : undefined}>
                    <td>{symbol ? <Link to={`/assets/${encodeURIComponent(symbol)}`} onClick={() => onOpen?.(symbol)}>{symbol}</Link> : '—'}</td>
                    <td>{rowName(row) || '—'}</td>
                    <td className="is-numeric tl-num">{money(rowPrice(row, quote))}</td>
                    <td className={`is-numeric tl-num ${tone(change)}`}>{signedPct(change)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
