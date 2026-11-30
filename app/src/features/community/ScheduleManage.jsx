import { useCallback, useEffect, useState } from 'react'
import { loadOwnedSchedules, updateOwnedSchedule } from './communityApi'

export default function ScheduleManage({ onChanged }) {
  const [rows, setRows] = useState([])
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState('')

  const load = useCallback(async () => {
    setStatus('loading')
    setError('')
    try {
      const data = await loadOwnedSchedules()
      setRows(data?.installations ?? [])
      setStatus('ready')
    } catch (err) {
      setError(err.serverMessage || err.message || 'Schedules could not be loaded.')
      setStatus('error')
    }
  }, [])

  useEffect(() => { load() }, [load])

  const change = async (row, nextStatus) => {
    setBusyId(row.id)
    setError('')
    try {
      await updateOwnedSchedule(row.id, { expectedRevision: row.revision, status: nextStatus })
      await load()
      if (onChanged) await onChanged()
    } catch (err) {
      setError(err.serverMessage || err.message || 'The schedule could not be updated.')
    } finally {
      setBusyId('')
    }
  }

  if (status === 'loading') return <p role="status">Loading schedules…</p>
  if (status === 'error') return <p role="alert" className="tl-neg tl-small">{error}</p>
  if (!rows.length) return null
  return (
    <section data-testid="imported-schedules">
      <h2 className="tl-content-subheading">Imported schedules</h2>
      {error && <p role="alert" className="tl-neg tl-small">{error}</p>}
      <ul className="tl-schedule-manage">
        {rows.map(row => (
          <li key={row.id}>
            <span>
              <strong>{row.title}</strong>
              <span className="tl-small tl-muted"> · {row.status === 'paused' ? 'Paused' : 'Active'}</span>
            </span>
            <span className="tl-schedule-manage__actions">
              <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" disabled={busyId === row.id}
                onClick={() => change(row, row.status === 'paused' ? 'active' : 'paused')}>
                {row.status === 'paused' ? 'Resume' : 'Pause'}
              </button>
              <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" disabled={busyId === row.id}
                onClick={() => change(row, 'archived')}>
                Remove
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
