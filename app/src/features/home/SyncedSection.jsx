import TableSection from '../../ui/TableSection'
import { useState } from 'react'
import { unsyncPersonality } from '../community/communityApi'
import { Link } from 'react-router-dom'
import SortableTable, { sortTableRows, toggleTableSort } from '../../ui/SortableTable'
import StatusMark, { syncStatus } from '../community/relationship/StatusMark'
import { profilePath } from '../community/paths'

function Unsync({ handle, onDone }) {
  const [busy, setBusy] = useState(false)
  const stop = async () => {
    setBusy(true)
    try {
      await unsyncPersonality(handle)
      onDone(handle)
    } finally {
      setBusy(false)
    }
  }
  return <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" disabled={busy} onClick={stop}>{busy ? 'Saving…' : 'Unsync'}</button>
}

const COLUMNS = [
  { id: 'name', label: 'Profile', value: row => row.displayName || row.handle },
  { id: 'status', label: 'Status', value: row => syncStatus(row).label },
  { id: 'actions', label: 'Actions', sortable: false },
]

/** Paper-account participation in profiles that broadcast. */
export default function SyncedSection({ syncs, onUnsync }) {
  const [sort, setSort] = useState({ column: 'name', direction: 'asc' })
  const rows = sortTableRows(syncs, COLUMNS, sort)
  return (
    <TableSection id="synced" titleId="portfolio-synced-title" title="Synced">
      <SortableTable columns={COLUMNS} sort={sort} onSort={column => toggleTableSort(setSort, column)} testId="synced-table">
        {rows.length === 0 ? <tr><td colSpan={COLUMNS.length} className="tl-portfolio-empty">No synced profiles.</td></tr> : rows.map(sync => {
          const status = syncStatus(sync)
          return <tr key={sync.handle}>
            <td><Link to={profilePath(sync.handle)}>{sync.displayName || sync.handle}</Link></td>
            <td><StatusMark kind={status.kind}>{status.label}</StatusMark></td>
            <td><Unsync handle={sync.handle} onDone={onUnsync} /></td>
          </tr>
        })}
      </SortableTable>
    </TableSection>
  )
}
