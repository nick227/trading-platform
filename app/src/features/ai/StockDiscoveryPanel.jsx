import { Link } from 'react-router-dom'
import { money, signedPct, shares, tone } from '../../ui/format'
import { rowChange, rowName, rowPrice, rowSymbol } from '../assets/directoryModel'

// `wide` columns give way on phones; `value` columns with no data in view are left out entirely.
const COLUMNS = [
  { key: 'symbol', label: 'Symbol', numeric: false, col: 'is-symbol' },
  { key: 'name', label: 'Name', numeric: false, col: 'is-name' },
  { key: 'sector', label: 'Sector', numeric: false, col: 'is-sector', wide: true },
  { key: 'price', label: 'Last', numeric: true, col: 'is-num' },
  { key: 'change', label: 'Change', numeric: true, col: 'is-num', value: rowChange },
  { key: 'bid', label: 'Bid', numeric: true, col: 'is-num', wide: true, value: r => r.bid },
  { key: 'ask', label: 'Ask', numeric: true, col: 'is-num', wide: true, value: r => r.ask },
  { key: 'volume', label: 'Volume', numeric: true, col: 'is-num', wide: true, value: r => r.volume }
]
const present = v => v != null && v !== '' && Number.isFinite(Number(v))
const cellClass = (column, extra = '') => [column.numeric && 'is-numeric', column.wide && 'is-wide', extra].filter(Boolean).join(' ') || undefined

function cell(column, row) {
  switch (column.key) {
    case 'symbol': {
      const symbol = rowSymbol(row)
      return symbol ? <Link to={`/assets/${encodeURIComponent(symbol)}`}>{symbol}</Link> : '—'
    }
    case 'name': return rowName(row) || '—'
    case 'sector': return row.sector || '—'
    case 'price': return <>{money(rowPrice(row))}{row.freshness && row.freshness !== 'fresh' ? <small className="tl-muted"> {row.freshness}</small> : null}</>
    case 'change': return signedPct(rowChange(row))
    case 'volume': return shares(row.volume)
    default: return money(row[column.key])
  }
}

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
  const columns = COLUMNS.filter(column => !column.value || rows.some(row => present(column.value(row))))
  return (
    <section aria-label="Stocks" data-testid="ai-stock-discovery">
      {status === 'loading' && <p role="status">Loading stocks…</p>}
      {status === 'error' && <p role="alert">Stocks are unavailable.</p>}
      {status === 'ready' && rows.length === 0 && <p data-testid="stocks-empty">No matching stocks.</p>}
      {status === 'ready' && rows.length > 0 && (
        <div className="tl-stocks-table-wrap">
          <table className="tl-stocks-table" data-testid="stocks-table">
            <colgroup>
              {columns.map(column => <col key={column.key} className={[column.col, column.wide && 'is-wide'].filter(Boolean).join(' ')} />)}
              <col className="is-watch" />
            </colgroup>
            <thead>
              <tr>
                {columns.map(column => {
                  const active = sort.key === column.key
                  return (
                    <th key={column.key} scope="col" className={cellClass(column)} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                      <button type="button" onClick={() => onSort?.(column.key)}>
                        {column.label}
                        {active && <span aria-hidden="true">{sort.dir === 'asc' ? '↑' : '↓'}</span>}
                      </button>
                    </th>
                  )
                })}
                <th scope="col"><span className="tl-visually-hidden">Watch</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => {
                const symbol = rowSymbol(row)
                const watching = watched.includes(symbol)
                return (
                  <tr key={symbol || rowName(row)} data-testid={symbol ? `stock-row-${symbol}` : undefined} onClickCapture={e => { if (symbol && e.target.closest('a')) onOpen?.(symbol) }}>
                    {columns.map(column => (
                      <td key={column.key}
                        className={cellClass(column, [column.numeric && 'tl-num', column.key === 'sector' && 'tl-muted', column.key === 'change' && tone(rowChange(row))].filter(Boolean).join(' '))}
                        title={column.key === 'price' ? `${row.freshness ?? 'unknown'} · ${row.observedAt ?? 'Observation time unavailable'} · ${row.source ?? 'unknown source'}` : undefined}>
                        {cell(column, row)}
                      </td>
                    ))}
                    <td>
                      {symbol && (
                        <button type="button" className="tl-stocks-watch" aria-pressed={watching} onClick={() => onWatch?.(symbol)}>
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
