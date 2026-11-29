import { DataCard, JsonRecord, SectionFrame, useRecord } from './consoleParts'

const COLUMNS = ['name', 'present', 'row_count', 'as_of', 'dataset_status']

function inventoryStatus(tables) {
  if (!tables?.length) return 'unavailable'
  const states = tables.map((row) => row.dataset_status)
  if (states.every((status) => status === 'unavailable')) return 'unavailable'
  if (states.every((status) => status === 'empty' || status === 'unavailable')) return 'empty'
  if (states.some((status) => status === 'stale')) return 'stale'
  return 'current'
}

export default function FoundationSection({ state }) {
  const [record, setRecord] = useRecord()
  const data = state.data
  return (
    <SectionFrame id="system" title="System status" state={state}>
      {data ? (
        <>
          <p className={`ae-status ae-status--${String(data.health?.overall || 'unavailable').toLowerCase()}`}>
            health {data.health?.overall ?? 'unavailable'}
          </p>
          <DataCard title="loop_heartbeats" dataset={data.heartbeats} columns={['loop_type', 'status', 'created_at', 'dataset_status']} onSelect={setRecord} selected={record} />
          <DataCard title="tables" dataset={{ dataset_status: inventoryStatus(data.tables), rows: data.tables ?? [], as_of: null }} columns={COLUMNS} onSelect={setRecord} selected={record} />
          <DataCard title="coverage" dataset={{ dataset_status: data.coverage?.dataset_status, as_of: null, rows: data.coverage?.timeframes ?? [] }} columns={['timeframe', 'row_count', 'coverage_start', 'coverage_end', 'dataset_status']} onSelect={setRecord} selected={record} />
          <DataCard title="price_bars months" dataset={{ dataset_status: data.coverage?.months?.length ? data.coverage.dataset_status : 'empty', rows: data.coverage?.months ?? [] }} columns={['month', 'row_count']} onSelect={setRecord} selected={record} />
          {data.infrastructure ? <DataCard title="infrastructure" dataset={{ dataset_status: 'current', rows: [data.infrastructure] }} columns={['database_path', 'profile_directory', 'pipeline_sentinel']} onSelect={setRecord} selected={record} /> : null}
          <JsonRecord record={record} />
        </>
      ) : null}
    </SectionFrame>
  )
}
