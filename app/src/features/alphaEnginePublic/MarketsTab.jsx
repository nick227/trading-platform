import { Suspense, lazy } from 'react'
import { useSearchParams } from 'react-router-dom'

const HorizonsTab = lazy(() => import('./HorizonsTab'))
const MacroTab = lazy(() => import('./MacroTab'))
const AnalogsTab = lazy(() => import('./AnalogsTab'))
const BaseRatesView = lazy(() => import('./BaseRatesView'))

const VIEWS = [
  { key: 'horizons', label: 'Time Horizons' },
  { key: 'macro', label: 'Economic Cycles' },
  { key: 'analogs', label: 'Historical Analogs' },
  { key: 'base-rates', label: 'Base Rates' },
]

/**
 * Unified Markets Research Surface (/alpha-engine/markets).
 * Lets readers switch cleanly between time horizons, economic cycles, historical analogs and base rates.
 */
export default function MarketsTab({ initialView = 'horizons' }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const raw = searchParams.get('view') || initialView
  const view = VIEWS.some((v) => v.key === raw) ? raw : 'horizons'

  const selectView = (nextView) => {
    const p = new URLSearchParams(searchParams)
    p.set('view', nextView)
    setSearchParams(p, { replace: true })
  }

  return (
    <div className="aep-ed" data-testid="alpha-engine-markets">
      <div className="aep-ed-switch" role="tablist" aria-label="Market research view">
        {VIEWS.map((v) => (
          <button
            key={v.key}
            type="button"
            role="tab"
            aria-selected={view === v.key}
            className={`aep-ed-switch__btn${view === v.key ? ' is-active' : ''}`}
            onClick={() => selectView(v.key)}
          >
            {v.label}
          </button>
        ))}
      </div>
      <Suspense fallback={<div className="aep-skeleton" aria-hidden="true" />}>
        {view === 'macro' ? <MacroTab /> : view === 'analogs' ? <AnalogsTab /> : view === 'base-rates' ? <BaseRatesView /> : <HorizonsTab />}
      </Suspense>
    </div>
  )
}
