import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useConsoleSection } from '../alphaEngine/useConsoleSection'
import { DataCard, JsonRecord, SectionFrame, StatusText, useRecord } from '../alphaEngine/consoleParts'
import '../alphaEngine/console.css'

export default function TaskHistory() {
  const { taskId } = useParams()
  const [query, setQuery] = useState({ limit: 25, offset: 0 })
  const state = useConsoleSection(`tasks/${encodeURIComponent(taskId)}`, query)
  const [record, setRecord] = useRecord()
  const task = state.data?.task
  return (
    <main className="tl-page ae-page" data-testid="task-history">
      <header className="ae-header">
        <h1 className="tl-title">{task?.task || taskId}</h1>
        <nav className="ae-contents" aria-label="Task sections">
          <Link to="/tasks">Tasks</Link>
          <Link to="/alpha-engine">Alpha Engine</Link>
        </nav>
      </header>
      <SectionFrame id="history" title="Execution history" state={state}>
        {task ? (
          <>
            <p className="ae-health">{task.schedule}</p>
            <StatusText status={task.dataset_status} asOf={task.last_run} />
            <span className="ae-results">
              {(task.results ?? []).map((result) => (
                <Link key={`${result.section}-${result.dataset}`} to={`/alpha-engine#${result.section}`}>{result.dataset}</Link>
              ))}
            </span>
            <DataCard
              title={task.history_table}
              dataset={state.data.runs}
              columns={task.history_columns}
              onPage={(offset) => setQuery({ ...query, offset })}
              onSelect={setRecord}
              selected={record}
              hideStatus
            />
            <JsonRecord record={record} />
          </>
        ) : null}
      </SectionFrame>
    </main>
  )
}
