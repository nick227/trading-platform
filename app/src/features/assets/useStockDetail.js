import { useCallback, useEffect, useState } from 'react'
import { get } from '../../api/client'
import { alphaFetch } from '../../api/services/alphaEngineService.js'
import { normalizeValuation } from '../home/homeApi'
import { computeRange, holdingFor, transformHistory } from './stockDetailModel'

const emptyRange = { min: 0, max: 0, range: 0 }

export function useStockDetail(symbol) {
  const [range, setRange] = useState('1Y')
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState(null)
  const [quote, setQuote] = useState(null)
  const [stats, setStats] = useState(null)
  const [company, setCompany] = useState(null)
  const [regime, setRegime] = useState(null)
  const [recommendation, setRecommendation] = useState(null)
  const [accuracy, setAccuracy] = useState(null)
  const [history, setHistory] = useState([])
  const [priceRange, setPriceRange] = useState(emptyRange)
  const [chartLoading, setChartLoading] = useState(true)
  const [holding, setHolding] = useState(null)

  const loadHolding = useCallback(() => {
    if (!symbol) return Promise.resolve()
    return get('/account/valuation')
      .then(data => setHolding(holdingFor(normalizeValuation(data), symbol)))
      .catch(() => setHolding(null))
  }, [symbol])

  const load = useCallback(() => {
    if (!symbol) return undefined
    let live = true
    setStatus('loading')
    setError(null)
    Promise.all([
      alphaFetch(`/ticker/${encodeURIComponent(symbol)}/dashboard?interval=1D`),
      alphaFetch(`/api/ticker/${encodeURIComponent(symbol)}/accuracy`).catch(() => null)
    ]).then(([data, accuracyData]) => {
      if (!live) return
      setQuote(data?.quote ?? null)
      setStats(data?.stats ?? null)
      setCompany(data?.company ?? null)
      setRegime(data?.regime ?? null)
      setRecommendation(data?.recommendation ?? null)
      setAccuracy(accuracyData)
      if (!data?.quote && !data?.stats && !data?.company) setStatus('error')
      else setStatus('ready')
      if (!data?.quote && !data?.stats && !data?.company) setError('Stock data is unavailable.')
    }).catch(err => {
      if (!live) return
      setStatus('error')
      setError(err?.message || 'Stock data is unavailable.')
    })
    return () => { live = false }
  }, [symbol])

  useEffect(() => load(), [load])

  useEffect(() => {
    if (!symbol) return undefined
    let live = true
    setChartLoading(true)
    alphaFetch(`/api/history/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}&interval=1D`)
      .then(data => {
        if (!live) return
        const points = transformHistory(data)
        setHistory(points)
        setPriceRange(computeRange(points))
      })
      .catch(() => {
        if (!live) return
        setHistory([])
        setPriceRange(emptyRange)
      })
      .finally(() => { if (live) setChartLoading(false) })
    return () => { live = false }
  }, [symbol, range])

  useEffect(() => { loadHolding() }, [loadHolding])

  const price = Number(quote?.price ?? quote?.last ?? stats?.price)
  const change = Number(quote?.dailyChangePct ?? quote?.changePct ?? quote?.change ?? stats?.dayChangePct)

  return {
    status,
    error,
    quote,
    stats,
    company,
    regime,
    recommendation,
    accuracy,
    history,
    priceRange,
    chartLoading,
    holding,
    range,
    setRange,
    reload: load,
    reloadHolding: loadHolding,
    price: Number.isFinite(price) ? price : null,
    change: Number.isFinite(change) ? change : null
  }
}
