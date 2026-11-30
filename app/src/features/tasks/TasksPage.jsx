import { Link } from 'react-router-dom'
import { Button } from '../../components/ui'
import { useConsoleSection } from '../alphaEngine/useConsoleSection'
import { StatusText } from '../alphaEngine/consoleParts'
import { ResultLinks, TaskControl } from './taskParts'
import '../alphaEngine/console.css'

function reported(value) {
  return value == null || value === '' ? 'not reported' : String(value)
}

export default function TasksPage() {
  const state = useConsoleSection('tasks', {})
  const tasks = state.data?.tasks ?? []
  return (
    <div data-testid="tasks-page">
      <header className="tl-admin-page-head">
        <div>
          <h1>Tasks</h1>
          <p className="tl-admin-page-sub">Scheduled jobs, their last run, and where the results landed.</p>
        </div>
        <div className="tl-admin-head-actions">
          <Button variant="secondary" onClick={state.retry} disabled={state.loading}>
            {state.loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </header>

      <section className="tl-admin-section" aria-label="Scheduled tasks" aria-busy={state.loading || undefined}>
        {state.error ? (
          <div className="tl-notice tl-notice--error tl-aligned-header" role="alert">
            <span>Request failed: {state.error.serverMessage || state.error.message || 'unavailable'}</span>
            <Button type="button" variant="secondary" size="sm" onClick={state.retry}>Retry</Button>
          </div>
        ) : null}
        {state.loading && !state.data ? <p className="tl-admin-page-sub">Loading…</p> : null}
        {state.data ? (
          <div className="tl-admin-table-card">
            <div className="tl-admin-table-scroll">
              <table className="tl-admin-table">
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Schedule</th>
                    <th>Last run</th>
                    <th>Last result</th>
                    <th className="tl-num">Total runs</th>
                    <th>Status</th>
                    <th>Results</th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.length === 0 ? (
                    <tr><td colSpan={7}>No rows</td></tr>
                  ) : tasks.map((task) => (
                    <tr key={task.id}>
                      <td className="tl-admin-cell-primary">
                        <Link to={`/admin/tasks/${encodeURIComponent(task.id)}`}>{task.task}</Link>
                      </td>
                      <td>{task.schedule}</td>
                      <td>{reported(task.last_run)}</td>
                      <td>{reported(task.last_result)}</td>
                      <td className="tl-num">{task.total_runs == null ? 'not reported' : task.total_runs}</td>
                      <td>
                        <StatusText status={task.dataset_status} />
                        <TaskControl task={task} onChanged={state.retry} />
                      </td>
                      <td><ResultLinks results={task.results} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  )
}
