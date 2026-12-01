import { Link } from 'react-router-dom'
import { money, signedPct, tone } from '../../ui/format'
import { rowChange, rowName, rowPrice, rowSymbol } from '../assets/directoryModel'

const COLUMNS = [
  { key: 'symbol', label: 'Symbol', numeric: false },
  { key: 'name', label: 'Company', numeric: false },
  { key: 'price', label: 'Price', numeric: true },
  { key: 'change', label: 'Today', numeric: true }
]

export default function StockDiscoveryPanel({
  rows = [],
  status = 'ready',
  sort = { key: 'priority', dir: 'asc' },
  onSort,
  watched = [],
  onWatch,
  onOpen,
  page = 1,
  pageSize = 20,
  total = 0,
  onPage
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return (
    <section aria-label="Stocks" data-testid="ai-stock-discovery">
      {status === 'loading' && <p role="status">Loading stocks…</p>}
      {status === 'error' && <p role="alert">Stocks are unavailable.</p>}
      {status === 'ready' && rows.length === 0 && <p data-testid="stocks-empty">No matching stocks.</p>}
      {status === 'ready' && rows.length > 0 && (
        <div className="tl-stocks-table-wrap">
          <table className="tl-stocks-table" data-testid="stocks-table">
            <thead>
              <tr>
                {COLUMNS.map(column => (
                  <th key={column.key} scope="col" className={column.numeric ? 'is-numeric' : ''} aria-sort={sort.key === column.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <button type="button" onClick={() => onSort?.(column.key)}>{column.label}</button>
                  </th>
                ))}
                <th scope="col"><span className="tl-visually-hidden">Watch</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => {
                const symbol = rowSymbol(row)
                const change = rowChange(row)
                const watching = watched.includes(symbol)
                return (
                  <tr key={symbol || rowName(row)} data-testid={symbol ? `stock-row-${symbol}` : undefined}>
                    <td>{symbol ? <Link to={`/assets/${encodeURIComponent(symbol)}`} onClick={() => onOpen?.(symbol)}>{symbol}</Link> : '—'}</td>
                    <td>{rowName(row) || '—'}</td>
                    <td className="is-numeric tl-num">{money(rowPrice(row))}</td>
                    <td className={`is-numeric tl-num ${tone(change)}`}>{signedPct(change)}</td>
                    <td>
                      {symbol && (
                        <button type="button" aria-pressed={watching} onClick={() => onWatch?.(symbol)}>
                          {watching ? 'Watching' : 'Watch'}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {status === 'ready' && total > pageSize && (
        <div className="tl-stocks-pager">
          <button type="button" disabled={page <= 1} onClick={() => onPage?.(page - 1)}>Previous</button>
          <span>{page} / {pages}</span>
          <button type="button" disabled={page >= pages} onClick={() => onPage?.(page + 1)}>Next</button>
        </div>
      )}
    </section>
  )
}
