import { Suspense, lazy } from 'react'
import { useSearchParams } from 'react-router-dom'

const HorizonsTab = lazy(() => import('./HorizonsTab'))
const MacroTab = lazy(() => import('./MacroTab'))
const AnalogsTab = lazy(() => import('./AnalogsTab'))

const VIEWS = [
  { key: 'horizons', label: 'Time Horizons' },
  { key: 'macro', label: 'Economic Cycles' },
  { key: 'analogs', label: 'Historical Analogs' },
]

export default function MarketsTab({ initialView = 'horizons' }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const raw = searchParams.get('view') || initialView
  const view = VIEWS.some((v) => v.key === raw) ? raw : 'horizons'

  return (
    <div data-testid="alpha-engine-markets">
      <div className="aep-ed-switch" role="tablist" aria-label="Market research view">
        {VIEWS.map((v) => (
          <button
            key={v.key}
            type="button"
            role="tab"
            aria-selected={view === v.key}
            className={`aep-ed-switch__btn${view === v.key ? ' is-active' : ''}`}
            onClick={() => setSearchParams({ view: v.key })}
          >
            {v.label}
          </button>
        ))}
      </div>
      <Suspense fallback={<div className="aep-skeleton" aria-hidden="true" />}>
        {view === 'macro' ? <MacroTab /> : view === 'analogs' ? <AnalogsTab /> : <HorizonsTab />}
      </Suspense>
    </div>
  )
}
