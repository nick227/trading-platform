import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useConsoleSection } from '../alphaEngine/useConsoleSection'
import { DataCard, JsonRecord, SectionFrame, StatusText, useRecord } from '../alphaEngine/consoleParts'
import { ResultLinks, TaskControl } from './taskParts'
import '../alphaEngine/console.css'

export default function TaskHistory() {
  const { taskId } = useParams()
  const [query, setQuery] = useState({ limit: 25, offset: 0 })
  const state = useConsoleSection(`tasks/${encodeURIComponent(taskId)}`, query)
  const [record, setRecord] = useRecord()
  const task = state.data?.task
  return (
    <div data-testid="task-history">
      <header className="tl-admin-page-head">
        <div>
          <h1>{task?.task || taskId}</h1>
          <p className="tl-admin-page-sub">
            <Link to="/admin/tasks">Tasks</Link>
          </p>
        </div>
      </header>
      <SectionFrame id="history" title="Execution history" state={state}>
        {task ? (
          <>
            <p className="ae-health">{task.schedule}</p>
            <StatusText status={task.dataset_status} asOf={task.last_run} />
            <TaskControl task={task} onChanged={state.retry} />
            <ResultLinks results={task.results} />
            {task.history_columns?.length ? (
            <DataCard
              title={task.history_table}
              dataset={state.data.runs}
              columns={task.history_columns}
              onPage={(offset) => setQuery({ ...query, offset })}
              onSelect={setRecord}
              selected={record}
              hideStatus
            />
            ) : <p className="ae-note">No execution records are stored for this task.</p>}
            <JsonRecord record={record} />
          </>
        ) : null}
      </SectionFrame>
    </div>
  )
}
