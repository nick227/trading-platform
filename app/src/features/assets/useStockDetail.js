import { useMemo, useState } from 'react'
import { useResource } from '../../data/useResource'
import { loadStockDossier } from '../alphaEnginePublic/data'
import { computeRange, transformHistory } from './stockDetailModel'
import { loadStockDashboard, loadStockHistory, stockDashboardKey, stockHistoryKey } from './stockData'

const emptyRange = { min: 0, max: 0, range: 0 }
const NO_POINTS = []

function readNumbers(quote, stats) {
  const price = Number(quote?.price ?? quote?.last ?? stats?.price)
  const change = Number(quote?.dailyChangePct ?? quote?.changePct ?? quote?.change ?? stats?.dayChangePct)
  return {
    price: Number.isFinite(price) ? price : null,
    change: Number.isFinite(change) ? change : null
  }
}

export function useStockDetail(symbol) {
  // The range belongs to the symbol it was chosen for; a new symbol starts at 1Y.
  const [chosen, setChosen] = useState({ symbol, range: '1Y' })
  const range = chosen.symbol === symbol ? chosen.range : '1Y'
  const setRange = next => setChosen({ symbol, range: next })

  const dashboard = useResource(symbol ? stockDashboardKey(symbol) : null, ({ signal }) => loadStockDashboard(symbol, { signal }))
  // Alpha Engine's company file (SEC figures, sector rank, calibrated range); absent for uncovered names.
  const dossierRes = useResource(symbol ? `stocks/${symbol}/dossier` : null, () => loadStockDossier(symbol))
  const historyRes = useResource(symbol ? stockHistoryKey(symbol, range) : null, ({ signal }) => loadStockHistory(symbol, range, { signal }))

  // While another range loads, the chart keeps the last one it drew for this symbol.
  const loaded = useMemo(() => (historyRes.data === undefined ? null : transformHistory(historyRes.data)), [historyRes.data])
  const [drawn, setDrawn] = useState({ symbol: null, points: NO_POINTS })
  if (loaded && drawn.points !== loaded) setDrawn({ symbol, points: loaded })
  const history = loaded ?? (drawn.symbol === symbol ? drawn.points : NO_POINTS)
  const priceRange = useMemo(() => (history.length ? computeRange(history) : emptyRange), [history])

  const data = dashboard.data
  const quote = data?.quote ?? null
  const stats = data?.stats ?? null
  const company = data?.company ?? null
  const error = dashboard.error
    ? (dashboard.error.message || 'Stock data is unavailable.')
    : data && !quote && !stats && !company
      ? 'Stock data is unavailable.'
      : historyRes.error
        ? (historyRes.error.message || 'Chart data is unavailable.')
        : null

  return {
    ...readNumbers(quote, stats),
    quote,
    stats,
    company,
    dossier: dossierRes.data ?? null,
    history,
    priceRange,
    range,
    setRange,
    profileLoading: Boolean(symbol) && dashboard.loading,
    chartLoading: Boolean(symbol) && historyRes.loading && history.length === 0,
    error
  }
}
