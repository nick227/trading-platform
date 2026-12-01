import { useCallback, useEffect, useRef, useState } from 'react'
import { get } from '../../api/client'
import { alphaFetch } from '../../api/services/alphaEngineService.js'
import { normalizeValuation } from '../home/homeApi'
import { computeRange, holdingFor, transformHistory } from './stockDetailModel'

const emptyRange = { min: 0, max: 0, range: 0 }

function settled(promise) {
  return promise.then(value => ({ ok: true, value })).catch(error => ({ ok: false, error }))
}

function readNumbers(quote, stats) {
  const price = Number(quote?.price ?? quote?.last ?? stats?.price)
  const change = Number(quote?.dailyChangePct ?? quote?.changePct ?? quote?.change ?? stats?.dayChangePct)
  return {
    price: Number.isFinite(price) ? price : null,
    change: Number.isFinite(change) ? change : null
  }
}

export function useStockDetail(symbol) {
  const [shown, setShown] = useState(symbol)
  const [range, setRange] = useState('1Y')
  const [refreshing, setRefreshing] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState(null)
  const [quote, setQuote] = useState(null)
  const [stats, setStats] = useState(null)
  const [company, setCompany] = useState(null)
  const [regime, setRegime] = useState(null)
  const [recommendation, setRecommendation] = useState(null)
  const [accuracy, setAccuracy] = useState(null)
  const [history, setHistory] = useState([])
  const [priceRange, setPriceRange] = useState(emptyRange)
  const [holding, setHolding] = useState(undefined)
  const profileSeq = useRef(0)
  const historySeq = useRef(0)
  const fetchedRange = useRef(null)

  if (shown !== symbol) {
    profileSeq.current += 1
    historySeq.current += 1
    fetchedRange.current = null
    setShown(symbol)
    setRange('1Y')
    setRefreshing(false)
    setLoaded(false)
    setError(null)
    setQuote(null)
    setStats(null)
    setCompany(null)
    setRegime(null)
    setRecommendation(null)
    setAccuracy(null)
    setHistory([])
    setPriceRange(emptyRange)
    setHolding(undefined)
  }

  const applyHistory = (data) => {
    const points = transformHistory(data)
    setHistory(points)
    setPriceRange(computeRange(points))
  }

  const reload = useCallback(() => {
    if (!symbol) return
    const pid = ++profileSeq.current
    const hid = ++historySeq.current
    const requestedRange = range
    const encoded = encodeURIComponent(symbol)
    setRefreshing(true)
    setError(null)
    Promise.all([
      settled(alphaFetch(`/ticker/${encoded}/dashboard?interval=1D`)),
      settled(alphaFetch(`/api/ticker/${encoded}/accuracy`)),
      settled(alphaFetch(`/api/history/${encoded}?range=${encodeURIComponent(requestedRange)}&interval=1D`)),
      settled(get('/account/valuation'))
    ]).then(([dashboard, accuracyData, historyData, valuation]) => {
      if (profileSeq.current !== pid) return
      if (dashboard.ok) {
        const data = dashboard.value
        setQuote(data?.quote ?? null)
        setStats(data?.stats ?? null)
        setCompany(data?.company ?? null)
        setRegime(data?.regime ?? null)
        setRecommendation(data?.recommendation ?? null)
        if (!data?.quote && !data?.stats && !data?.company) setError('Stock data is unavailable.')
      } else {
        setError(dashboard.error?.message || 'Stock data is unavailable.')
      }
      setAccuracy(accuracyData.ok ? accuracyData.value : null)
      if (historySeq.current === hid && historyData.ok) {
        applyHistory(historyData.value)
        fetchedRange.current = requestedRange
      }
      if (valuation.ok) setHolding(holdingFor(normalizeValuation(valuation.value), symbol))
      setLoaded(true)
    }).finally(() => {
      if (profileSeq.current === pid) setRefreshing(false)
    })
  }, [symbol, range])

  useEffect(() => {
    if (!loaded || !symbol || fetchedRange.current === range) return undefined
    const hid = ++historySeq.current
    const nextRange = range
    fetchedRange.current = nextRange
    let live = true
    alphaFetch(`/api/history/${encodeURIComponent(symbol)}?range=${encodeURIComponent(nextRange)}&interval=1D`)
      .then(data => { if (live && historySeq.current === hid) applyHistory(data) })
      .catch(err => { if (live && historySeq.current === hid) setError(err?.message || 'Chart data is unavailable.') })
    return () => { live = false }
  }, [loaded, range, symbol])

  return {
    ...readNumbers(quote, stats),
    stats,
    company,
    regime,
    recommendation,
    accuracy,
    history,
    priceRange,
    holding,
    range,
    setRange,
    reload,
    refreshing,
    loaded,
    error
  }
}
