import { Link } from 'react-router-dom'
import { money, signedPct, shares, tone } from '../../ui/format'
import { rowChange, rowName, rowPrice, rowSymbol } from '../assets/directoryModel'

const COLUMNS = [
  { key: 'symbol', label: 'Symbol', numeric: false },
  { key: 'name', label: 'Name', numeric: false },
  { key: 'sector', label: 'Sector', numeric: false },
  { key: 'price', label: 'Last', numeric: true },
  { key: 'change', label: 'Change', numeric: true },
  { key: 'bid', label: 'Bid', numeric: true },
  { key: 'ask', label: 'Ask', numeric: true },
  { key: 'volume', label: 'Volume', numeric: true }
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
            <colgroup>
              <col className="is-symbol" />
              <col className="is-name" />
              <col className="is-sector" />
              <col className="is-num" />
              <col className="is-num" />
              <col className="is-num" />
              <col className="is-num" />
              <col className="is-num" />
              <col className="is-watch" />
            </colgroup>
            <thead>
              <tr>
                {COLUMNS.map(column => {
                  const active = sort.key === column.key
                  return (
                    <th key={column.key} scope="col" className={column.numeric ? 'is-numeric' : ''} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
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
                const change = rowChange(row)
                const watching = watched.includes(symbol)
                return (
                  <tr key={symbol || rowName(row)} data-testid={symbol ? `stock-row-${symbol}` : undefined}>
                    <td>{symbol ? <Link to={`/assets/${encodeURIComponent(symbol)}`} onClick={() => onOpen?.(symbol)}>{symbol}</Link> : '—'}</td>
                    <td>{rowName(row) || '—'}</td>
                    <td className="tl-muted">{row.sector || '—'}</td>
                    <td className="is-numeric tl-num" title={`${row.freshness ?? 'unknown'} · ${row.observedAt ?? 'Observation time unavailable'} · ${row.source ?? 'unknown source'}`}>{money(rowPrice(row))}<small className="tl-muted"> {row.freshness ?? 'unknown'}</small></td>
                    <td className={`is-numeric tl-num ${tone(change)}`}>{signedPct(change)}</td>
                    <td className="is-numeric tl-num">{money(row.bid)}</td>
                    <td className="is-numeric tl-num">{money(row.ask)}</td>
                    <td className="is-numeric tl-num">{shares(row.volume)}</td>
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
