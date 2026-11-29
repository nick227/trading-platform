import { DataCard, JsonRecord, SectionFrame, useRecord } from './consoleParts'

function inventoryNote(tables) {
  const rows = tables ?? []
  const empty = rows.filter((row) => row.dataset_status === 'empty').length
  return `${empty} of ${rows.length} empty`
}

export default function FoundationSection({ state }) {
  const [record, setRecord] = useRecord()
  const data = state.data
  return (
    <SectionFrame id="system" title="System status" state={state}>
      {data ? (
        <>
          <p className="ae-health">overall health: {data.health?.overall ?? 'unavailable'}</p>
          <DataCard title="loop_heartbeats" dataset={data.heartbeats} columns={['loop_type', 'status', 'created_at', 'dataset_status']} onSelect={setRecord} selected={record} />
          <DataCard title="table inventory" note={inventoryNote(data.tables)} hideStatus dataset={{ rows: data.tables ?? [] }} columns={['name', 'present', 'row_count', 'as_of', 'dataset_status']} onSelect={setRecord} selected={record} />
          <DataCard title="price_bars coverage by timeframe" dataset={{ dataset_status: data.coverage?.dataset_status, rows: data.coverage?.timeframes ?? [] }} columns={['timeframe', 'row_count', 'coverage_start', 'coverage_end']} onSelect={setRecord} selected={record} />
          <DataCard title="price_bars coverage by month" dataset={{ dataset_status: data.coverage?.months?.length ? data.coverage.dataset_status : 'empty', rows: data.coverage?.months ?? [] }} columns={['month', 'row_count']} onSelect={setRecord} selected={record} />
          {data.infrastructure ? <DataCard title="infrastructure" hideStatus dataset={{ rows: [data.infrastructure] }} columns={['database_path', 'profile_directory', 'pipeline_sentinel']} onSelect={setRecord} selected={record} /> : null}
          <JsonRecord record={record} />
        </>
      ) : null}
    </SectionFrame>
  )
}
