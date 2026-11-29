import { Link } from 'react-router-dom'
import { useConsoleSection } from '../alphaEngine/useConsoleSection'
import { SectionFrame, StatusText } from '../alphaEngine/consoleParts'
import '../alphaEngine/console.css'

function reported(value) {
  return value == null || value === '' ? 'not reported' : String(value)
}

export default function TasksPage() {
  const state = useConsoleSection('tasks', {})
  const tasks = state.data?.tasks ?? []
  return (
    <main className="tl-page ae-page" data-testid="tasks-page">
      <header className="ae-header">
        <h1 className="tl-title">Tasks</h1>
        <nav className="ae-contents" aria-label="Task sections">
          <Link to="/alpha-engine">Alpha Engine</Link>
        </nav>
      </header>
      <SectionFrame id="tasks" title="Scheduled tasks" state={state}>
        <div className="tl-internal-scroll ae-table-wrap">
          <table className="tl-table">
            <thead>
              <tr>
                {['Task', 'Schedule', 'Last Run', 'Last Result', 'Total Runs', 'Status', 'Results'].map((label) => (
                  <th key={label} className={label === 'Total Runs' ? 'r' : undefined}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tasks.length === 0 ? (
                <tr><td colSpan={7}>No rows</td></tr>
              ) : tasks.map((task) => (
                <tr key={task.id}>
                  <td><Link to={`/tasks/${encodeURIComponent(task.id)}`}>{task.task}</Link></td>
                  <td>{task.schedule}</td>
                  <td>{reported(task.last_run)}</td>
                  <td>{reported(task.last_result)}</td>
                  <td className="r">{task.total_runs == null ? 'not reported' : task.total_runs}</td>
                  <td><StatusText status={task.dataset_status} /></td>
                  <td>
                    <span className="ae-results">
                      {(task.results ?? []).map((result) => (
                        <Link key={`${result.section}-${result.dataset}`} to={`/alpha-engine#${result.section}`}>{result.dataset}</Link>
                      ))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionFrame>
    </main>
  )
}
