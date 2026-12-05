import './sortable-table.css'

export function sortTableRows(rows, columns, sort) {
  const column = columns.find(column => column.id === sort.column)
  if (!column) return rows
  return [...rows].sort((a, b) => {
    const av = column.value ? column.value(a) : a[column.id]
    const bv = column.value ? column.value(b) : b[column.id]
    if (av == null || av === '') return bv == null || bv === '' ? 0 : 1
    if (bv == null || bv === '') return -1
    const comparison = column.numeric ? Number(av) - Number(bv) : String(av).localeCompare(String(bv))
    return comparison * (sort.direction === 'asc' ? 1 : -1)
  })
}

export function toggleTableSort(setSort, column) {
  setSort(current => ({ column, direction: current.column === column && current.direction === 'asc' ? 'desc' : 'asc' }))
}

export default function SortableTable({ columns, sort, onSort, children, testId }) {
  return <div className="tl-portfolio-table-wrap">
    <table className="tl-portfolio-table" data-testid={testId}>
      <thead><tr>{columns.map(column => <th key={column.id} scope="col"
        className={`${column.numeric ? 'is-numeric' : ''}${column.detail ? ' is-detail' : ''}`}
        aria-sort={column.sortable === false ? undefined : sort.column === column.id ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
        {column.sortable === false ? <span className="tl-table-heading">{column.label}</span> : <button type="button" onClick={() => onSort(column.id)} aria-label={`Sort by ${column.label}`}>
          {column.label}<span aria-hidden="true" className="tl-portfolio-sort-mark">{sort.column === column.id ? (sort.direction === 'asc' ? '↑' : '↓') : '↕'}</span>
        </button>}
      </th>)}</tr></thead>
      <tbody>{children}</tbody>
    </table>
  </div>
}
