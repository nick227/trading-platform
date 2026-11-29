import EngineView from './EngineView'
import { ExportLink, StatusText } from './consoleParts'
import { RECORD_GROUPS, SYSTEM_ITEMS } from './recordCatalog'
import { useConsoleSection } from './useConsoleSection'

function RecordRow({ label, dataset, columns, filename }) {
  return (
    <div className="ae-record">
      <span>{label}</span>
      <StatusText status={dataset?.dataset_status} asOf={dataset?.as_of} />
      <ExportLink filename={filename} columns={columns} rows={dataset?.rows ?? []} />
    </div>
  )
}

function Group({ title, state, items }) {
  return (
    <section className="ae-record-group" aria-labelledby={`${title}-records`}>
      <h2 id={`${title}-records`} className="tl-section-title">{title}</h2>
      <EngineView state={state}>
        {state.data ? items.map((item) => (
          <RecordRow key={item.label} label={item.label} dataset={item.read(state.data)} columns={item.columns} filename={item.file} />
        )) : null}
      </EngineView>
    </section>
  )
}

export default function RecordsView() {
  const foundation = useConsoleSection('foundation', {})
  const sections = {
    market: useConsoleSection('market', { limit: 100 }),
    discovery: useConsoleSection('discovery', { limit: 100 }),
    events: useConsoleSection('events', { limit: 100 }),
    predictions: useConsoleSection('predictions', { limit: 100 }),
    strategies: useConsoleSection('strategies', { limit: 100 }),
    consensus: useConsoleSection('consensus', { limit: 100 }),
    ml: useConsoleSection('ml', { limit: 100 }),
  }
  return (
    <div className="ae-records">
      <Group title="System" state={foundation} items={SYSTEM_ITEMS} />
      {RECORD_GROUPS.map((group) => (
        <Group key={group.title} title={group.title} state={sections[group.section]} items={group.items} />
      ))}
    </div>
  )
}
