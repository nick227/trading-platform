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
  { id: 'detail', label: 'Latest', sortable: false },
  { id: 'actions', label: 'Actions', sortable: false },
]

function syncDetail(sync) {
  if (!sync.broadcasting || sync.simulationStatus === 'not_broadcasting') {
    return 'Broadcasting paused on this profile.'
  }
  if (sync.sourceBotEnabled === false || sync.simulationStatus === 'source_paused') {
    return 'Source program is paused.'
  }
  if ((sync.pendingOrders ?? 0) > 0) {
    return `${sync.pendingOrders} synced ${sync.pendingOrders === 1 ? 'order' : 'orders'} queued for next eligible open.`
  }
  if (sync.latestEvaluation?.humanSummary) {
    return `Last check (${sync.latestEvaluation.session}): ${sync.latestEvaluation.humanSummary}`
  }
  if (sync.latestRefusal?.reason) {
    return `Last synced order declined (${sync.latestRefusal.reason}).`
  }
  if (sync.simulationStatus === 'simulated' && sync.lastSession) {
    return `Last simulated session: ${sync.lastSession}.`
  }
  return 'Watching for the next confirmed paper fill.'
}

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
            <td className="tl-meta">{syncDetail(sync)}</td>
            <td><Unsync handle={sync.handle} onDone={onUnsync} /></td>
          </tr>
        })}
      </SortableTable>
    </TableSection>
  )
}
