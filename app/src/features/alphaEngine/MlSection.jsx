import { DataCard, FilterField, JsonRecord, SectionFrame, useRecord } from './consoleParts'

function factorRows(record) {
  const importance = record?.feature_importance_json
  const weights = record?.weights_json
  if (!importance || typeof importance !== 'object' || Array.isArray(importance)) return []
  return Object.keys(importance).map((factor) => ({
    factor,
    feature_importance: importance[factor],
    weight: weights && typeof weights === 'object' ? weights[factor] ?? null : null,
  }))
}

export default function MlSection({ state, query, setQuery }) {
  const [record, setRecord] = useRecord()
  const data = state.data
  const shown = record ?? data?.models?.rows?.[0] ?? null
  const factors = factorRows(shown)
  return (
    <SectionFrame id="ml" title="Machine learning" state={state}>
      <div className="ae-filters">
        <FilterField label="horizon" value={query.horizon} onChange={(horizon) => setQuery({ ...query, horizon, offset: 0 })} />
      </div>
      {data ? (
        <>
          <DataCard title="ml_models" dataset={data.models} columns={['model_id', 'horizon', 'train_start', 'train_end', 'passed_gate', 'operational_status', 'model_accuracy', 'baseline_accuracy', 'ic_score', 'win_rate', 'created_at']} onPage={(offset) => setQuery({ ...query, offset })} onSelect={setRecord} selected={record} />
          <DataCard title="factors" dataset={{ dataset_status: factors.length ? (shown?.operational_status || 'current') : (data.models?.dataset_status || 'empty'), rows: factors }} columns={['factor', 'feature_importance', 'weight']} onSelect={setRecord} selected={record} />
          <JsonRecord record={record} />
        </>
      ) : null}
    </SectionFrame>
  )
}
