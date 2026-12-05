import { useState } from 'react'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import SortableTable, { sortTableRows, toggleTableSort } from '../SortableTable'

const columns = [{ id: 'name', label: 'Name' }, { id: 'value', label: 'Value', numeric: true }]
const rows = [{ name: 'B', value: 20 }, { name: 'A', value: 3 }, { name: 'C', value: null }]
function Example() {
  const [sort, setSort] = useState({ column: 'name', direction: 'asc' })
  return <SortableTable columns={columns} sort={sort} onSort={column => toggleTableSort(setSort, column)}>
    {sortTableRows(rows, columns, sort).map(row => <tr key={row.name}><td>{row.name}</td><td>{row.value ?? '—'}</td></tr>)}
  </SortableTable>
}
describe('sortable table', () => {
  it('sorts numbers in both directions, keeps missing values last, and announces direction', () => {
    render(<Example />)
    const names = () => screen.getAllByRole('row').slice(1).map(row => within(row).getAllByRole('cell')[0].textContent)
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Value' }))
    expect(names()).toEqual(['A', 'B', 'C'])
    expect(screen.getByRole('columnheader', { name: 'Value' })).toHaveAttribute('aria-sort', 'ascending')
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Value' }))
    expect(names()).toEqual(['B', 'A', 'C'])
    expect(screen.getByRole('columnheader', { name: 'Value' })).toHaveAttribute('aria-sort', 'descending')
  })
})
