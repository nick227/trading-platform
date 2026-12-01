import { useEffect, useState } from 'react'
import { alphaFetch } from '../../api/services/alphaEngineService.js'
import { computeRange, transformHistory } from './stockDetailModel'
import { loadOnce, settle } from './loadOnce'

const emptyRange = { min: 0, max: 0, range: 0 }

function readNumbers(quote, stats) {
  const price = Number(quote?.price ?? quote?.last ?? stats?.price)
  const change = Number(quote?.dailyChangePct ?? quote?.changePct ?? quote?.change ?? stats?.dayChangePct)
  return {
    price: Number.isFinite(price) ? price : null,
    change: Number.isFinite(change) ? change : null
  }
}

function applyHistory(data, setHistory, setPriceRange) {
  const points = transformHistory(data)
  setHistory(points)
  setPriceRange(computeRange(points))
}

export function useStockDetail(symbol) {
  const [shown, setShown] = useState(symbol)
  const [range, setRange] = useState('1Y')
  const [profileLoading, setProfileLoading] = useState(Boolean(symbol))
  const [accuracyLoading, setAccuracyLoading] = useState(Boolean(symbol))
  const [chartLoading, setChartLoading] = useState(Boolean(symbol))
  const [error, setError] = useState(null)
  const [quote, setQuote] = useState(null)
  const [stats, setStats] = useState(null)
  const [company, setCompany] = useState(null)
  const [regime, setRegime] = useState(null)
  const [recommendation, setRecommendation] = useState(null)
  const [accuracy, setAccuracy] = useState(null)
  const [history, setHistory] = useState([])
  const [priceRange, setPriceRange] = useState(emptyRange)

  if (shown !== symbol) {
    setShown(symbol)
    setRange('1Y')
    setError(null)
    setQuote(null)
    setStats(null)
    setCompany(null)
    setRegime(null)
    setRecommendation(null)
    setAccuracy(null)
    setHistory([])
    setPriceRange(emptyRange)
    setProfileLoading(Boolean(symbol))
    setAccuracyLoading(Boolean(symbol))
    setChartLoading(Boolean(symbol))
  }

  useEffect(() => {
    if (!symbol) return undefined
    let live = true
    const encoded = encodeURIComponent(symbol)
    loadOnce(`profile:${symbol}`, () => settle(alphaFetch(`/ticker/${encoded}/dashboard?interval=1D`)))
      .then(result => {
        if (!live) return
        if (result.ok) {
          const data = result.value
          setQuote(data?.quote ?? null)
          setStats(data?.stats ?? null)
          setCompany(data?.company ?? null)
          setRegime(data?.regime ?? null)
          setRecommendation(data?.recommendation ?? null)
          if (!data?.quote && !data?.stats && !data?.company) setError('Stock data is unavailable.')
        } else {
          setError(result.error?.message || 'Stock data is unavailable.')
        }
      })
      .finally(() => { if (live) setProfileLoading(false) })
    loadOnce(`accuracy:${symbol}`, () => settle(alphaFetch(`/api/ticker/${encoded}/accuracy`)))
      .then(result => { if (live) setAccuracy(result.ok ? result.value : null) })
      .finally(() => { if (live) setAccuracyLoading(false) })
    return () => { live = false }
  }, [symbol])

  useEffect(() => {
    if (!symbol) return undefined
    let live = true
    const encoded = encodeURIComponent(symbol)
    loadOnce(`history:${symbol}:${range}`, () => settle(alphaFetch(`/api/history/${encoded}?range=${encodeURIComponent(range)}&interval=1D`)))
      .then(result => {
        if (!live) return
        if (result.ok) applyHistory(result.value, setHistory, setPriceRange)
        else setError(result.error?.message || 'Chart data is unavailable.')
      })
      .finally(() => { if (live) setChartLoading(false) })
    return () => { live = false }
  }, [symbol, range])

  return {
    ...readNumbers(quote, stats),
    quote,
    stats,
    company,
    regime,
    recommendation,
    accuracy,
    history,
    priceRange,
    range,
    setRange,
    profileLoading,
    accuracyLoading,
    chartLoading,
    error
  }
}
