import { Link } from 'react-router-dom'
import { post } from '../../api/client'
import { Button } from '../../components/ui'

export function ResultLinks({ results }) {
  return (
    <span className="ae-results">
      {(results ?? []).map((result) => result.section ? (
        <Link key={`${result.section}-${result.dataset}`} to={`/admin/alpha-engine#${result.section}`}>{result.dataset}</Link>
      ) : (
        <span key={result.dataset}>{result.dataset}</span>
      ))}
    </span>
  )
}

export function TaskControl({ task, onChanged }) {
  if (!task?.controllable) return null
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={() => post(`/alpha-engine/console/tasks/${encodeURIComponent(task.id)}`, { enabled: !task.enabled }).then(onChanged)}
    >
      {task.enabled ? 'Disable' : 'Enable'}
    </Button>
  )
}
