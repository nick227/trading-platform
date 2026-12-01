import { useEffect, useState } from 'react'
import { get } from '../../api/client'
import { alphaFetch } from '../../api/services/alphaEngineService.js'
import { normalizeValuation } from '../home/homeApi'
import { loadOnce, settle } from '../assets/loadOnce'

function readPrice(quote, stats) {
  const price = Number(quote?.price ?? quote?.last ?? stats?.price)
  const change = Number(quote?.dailyChangePct ?? quote?.changePct ?? quote?.change ?? stats?.dayChangePct)
  return {
    price: Number.isFinite(price) ? price : null,
    change: Number.isFinite(change) ? change : null
  }
}

export function useTransaction(symbol) {
  const [shown, setShown] = useState(symbol)
  const [quote, setQuote] = useState(null)
  const [stats, setStats] = useState(null)
  const [company, setCompany] = useState(null)
  const [cash, setCash] = useState(null)
  const [portfolioId, setPortfolioId] = useState(null)
  const [pricePending, setPricePending] = useState(Boolean(symbol))
  const [cashPending, setCashPending] = useState(Boolean(symbol))
  const [error, setError] = useState(null)

  if (shown !== symbol) {
    setShown(symbol)
    setQuote(null)
    setStats(null)
    setCompany(null)
    setCash(null)
    setPortfolioId(null)
    setError(null)
    setPricePending(Boolean(symbol))
    setCashPending(Boolean(symbol))
  }

  useEffect(() => {
    if (!symbol) return undefined
    let live = true
    const encoded = encodeURIComponent(symbol)
    loadOnce(`profile:${symbol}`, () => settle(alphaFetch(`/ticker/${encoded}/dashboard?interval=1D`)))
      .then(result => {
        if (!live) return
        if (!result.ok) {
          setError(result.error?.message || 'Stock data is unavailable.')
          return
        }
        const data = result.value
        setQuote(data?.quote ?? null)
        setStats(data?.stats ?? null)
        setCompany(data?.company ?? null)
        if (!data?.quote && !data?.company) setError('Stock data is unavailable.')
      })
      .finally(() => { if (live) setPricePending(false) })
    loadOnce('bankroll', () => settle(get('/account/valuation')))
      .then(result => {
        if (!live) return
        const valuation = result.ok ? normalizeValuation(result.value) : null
        setCash(valuation?.availableCash ?? valuation?.cash ?? null)
        setPortfolioId(result.ok ? (result.value?.defaultPaperPortfolioId ?? result.value?.data?.defaultPaperPortfolioId ?? null) : null)
      })
      .finally(() => { if (live) setCashPending(false) })
    return () => { live = false }
  }, [symbol])

  const name = company?.name || company?.companyName || company?.shortName || symbol
  return { ...readPrice(quote, stats), name, cash, portfolioId, pricePending, cashPending, error }
}
