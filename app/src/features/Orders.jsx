import { PageIdentity } from '../components/content/ContentBlocks'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { get } from '../api/client.js'
import { getAvailableStocks } from '../services/marketData.js'
import { useOrderBootstrap } from '../hooks/useOrderBootstrap.js'
import { useChartHistory } from '../hooks/useChartHistory.js'
import { isMarketClosed, getQuoteFreshness } from '../utils/market.js'

import SearchableDropdown from './orders/components/SearchableDropdown.jsx'
import PriceChart from './orders/components/PriceChart.jsx'
import AlphaPanel from './orders/components/AlphaPanel.jsx'
import CompanyPanel from './orders/components/CompanyPanel.jsx'
import TickerStatsPanel from './orders/components/TickerStatsPanel.jsx'
import PaperOrderTicket from './orders/components/PaperOrderTicket.jsx'
import OwnershipPanel from './orders/components/OwnershipPanel.jsx'
import RecentExecutions from './orders/components/RecentExecutions.jsx'
import SchedulingAndBotsPanel from './orders/components/SchedulingAndBotsPanel.jsx'
import TopTemplatesPanel from './orders/components/TopTemplatesPanel.jsx'
import ResearchPanel from './orders/components/ResearchPanel.jsx'
import RecommendationPanel from './orders/components/RecommendationPanel.jsx'
import EngineSignalsPanel from './orders/components/EngineSignalsPanel.jsx'
import PendingOrdersWidget from '../components/PendingOrdersWidget.jsx'
import { useAuth } from '../app/AuthProvider'
import PageSkeleton from '../components/PageSkeleton.jsx'
import ErrorState from '../components/ErrorState.jsx'
import usePageData from '../hooks/usePageData.js'
import pageTitleService from '../services/pageTitleService.js'

export default function Orders() {
  const location = useLocation()
  const [searchParams] = useSearchParams()

  // ── Stock list ──────────────────────────────────────────────────────────────
  const [stocks, setStocks] = useState([])
  const [selectedStock, setSelectedStock] = useState(null)
  const [stocksLoading, setStocksLoading] = useState(true)
  const [chartRange, setChartRange] = useState('1Y')

  // ── Internal paper account ────────────────────────────────────────────
  const [paperContext, setPaperContext] = useState(null)
  const [ownershipData, setOwnershipData] = useState(null)
  const marketStatus = isMarketClosed() ? 'CLOSED' : 'OPEN'
  const nextOpen = null
  const [pageInitError, setPageInitError] = useState(null)

  // ── Bootstrap data (via hook — AbortController-based race protection) ───────
  const {
    bootstrapData: marketBootstrapData, loading: bootstrapLoading, error: bootstrapError,
    refresh: refreshBootstrap,
  } = useOrderBootstrap(selectedStock?.symbol, '1Y', setSelectedStock)

  const {
    history: priceHistory,
    priceRange,
    loading: chartLoading,
  } = useChartHistory(selectedStock?.symbol, chartRange, '1D')

  // ── Live quote auto-refresh (visibility-aware polling with refs) ────────────────────────
  const [liveQuote, setLiveQuote] = useState(null)
  const [quoteError, setQuoteError] = useState(null)
  const [lastGoodQuote, setLastGoodQuote] = useState(null)
  const [lastQuoteTime, setLastQuoteTime] = useState(null)

  // ── Memoized selected stock display model ───────────────────────────────────
  const displayStock = useMemo(() => {
    if (!selectedStock) return null

    // Base stock data
    const base = {
      ...selectedStock,
      price: selectedStock.price || 0,
      change: selectedStock.change || 0,
      volume: selectedStock.volume || 0
    }

    // Overlay live quote if available
    if (liveQuote && !quoteError) {
      return {
        ...base,
        price: liveQuote.price || base.price,
        change: liveQuote.change || base.change,
        volume: liveQuote.volume || base.volume,
        timestamp: liveQuote.updatedAt,
        freshness: liveQuote.freshness || 'unknown',
        ageMs: liveQuote.ageMs || 0
      }
    }

    // Use last good quote if available during errors
    if (quoteError && lastGoodQuote) {
      return {
        ...base,
        price: lastGoodQuote.price || base.price,
        change: lastGoodQuote.change || base.change,
        volume: lastGoodQuote.volume || base.volume,
        timestamp: lastGoodQuote.updatedAt,
        freshness: 'delayed',
        ageMs: Date.now() - lastQuoteTime
      }
    }

    return base
  }, [selectedStock, liveQuote, quoteError, lastGoodQuote, lastQuoteTime])

  // Use refs to avoid effect restarts when visibility/focus changes
  const visibilityRef = useRef(true)
  const focusRef = useRef(true)

  // Track page visibility and window focus (update refs, don't restart effect)
  useEffect(() => {
    const handleVisibilityChange = () => {
      visibilityRef.current = !document.hidden
    }

    const handleFocus = () => { focusRef.current = true }
    const handleBlur = () => { focusRef.current = false }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('focus', handleFocus)
    window.addEventListener('blur', handleBlur)

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('focus', handleFocus)
      window.removeEventListener('blur', handleBlur)
    }
  }, [])

  // Determine polling interval based on visibility state and market hours (reads refs)
  const getPollingInterval = () => {
    if (!focusRef.current) return null // Pause when window is blurred
    if (!visibilityRef.current) return 20000 // 20 seconds when tab is hidden
    if (isMarketClosed()) return 60000 // 60 seconds when market is closed
    return 3000 // 3 seconds when market is open and tab is visible
  }

  useEffect(() => {
    if (!selectedStock?.symbol) {
      setLiveQuote(null)
      setQuoteError(null)
      return
    }

    const controller = new AbortController()
    let timeoutId = null

    const fetchQuote = async () => {
      try {
        const response = await fetch(`/api/market/quote/${selectedStock.symbol}`)
        if (!response.ok) throw new Error('Quote fetch failed')
        const quote = await response.json()
        if (!controller.signal.aborted) {
          setLiveQuote(quote)
          setLastGoodQuote(quote)
          setLastQuoteTime(Date.now())
          setQuoteError(null)
          // Update selectedStock with live price
          setSelectedStock(prev => {
            if (!prev || prev.symbol !== selectedStock.symbol) return prev
            return {
              ...prev,
              price: Number.isFinite(quote?.price) ? quote.price : prev.price,
              change: Number.isFinite(quote?.change) ? quote.change : prev.change,
              volume: Number.isFinite(quote?.volume) ? quote.volume : prev.volume,
              timestamp: quote?.updatedAt ?? prev.timestamp,
              freshness: quote?.freshness || prev.freshness || 'unknown',
              ageMs: Number.isFinite(quote?.ageMs) ? quote.ageMs : (prev.ageMs || 0)
            }
          })
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setQuoteError('Live quote unavailable')
          console.warn('Live quote fetch failed:', err)
        }
      }

      // Schedule next fetch based on visibility state
      const interval = getPollingInterval()
      if (interval && !controller.signal.aborted) {
        timeoutId = setTimeout(fetchQuote, interval)
      }
    }

    // Initial fetch
    fetchQuote()

    return () => {
      controller.abort()
      if (timeoutId) clearTimeout(timeoutId)
    }
  }, [selectedStock?.symbol, setSelectedStock])

  const accountRequest = useRef(0)
  const refreshPaperAccount = useCallback(async () => {
    const request = ++accountRequest.current
    setPaperContext(null)
    setOwnershipData(null)
    if (!selectedStock?.symbol) return
    const symbol = selectedStock.symbol
    const [context, ownership] = await Promise.allSettled([
      get('/orders/context', { ticker: symbol }),
      get('/orders/bootstrap', { ticker: symbol })
    ])
    if (request !== accountRequest.current) return
    setPaperContext(context.status === 'fulfilled' ? context.value : null)
    setOwnershipData(ownership.status === 'fulfilled' ? ownership.value : null)
  }, [selectedStock?.symbol])
  useEffect(() => { refreshPaperAccount(); return () => { accountRequest.current += 1 } }, [refreshPaperAccount])
  const bootstrapData = { ...marketBootstrapData, userOwnership: ownershipData?.ticker === selectedStock?.symbol ? ownershipData?.userOwnership : null }

  // ── Load stock list ─────────────────────────────────────────────────────────
  const fetchOrdersPage = useCallback(async () => {
    console.log('fetchOrdersPage called')
    try {
      setPageInitError(null)
      setStocksLoading(true)
      const [stocksResult] = await Promise.allSettled([
        getAvailableStocks(),
      ])



      if (stocksResult.status === 'fulfilled') {
        const stockList = Array.isArray(stocksResult.value) ? stocksResult.value : []
        console.log('Setting stocks:', stockList.length)
        setStocks(stockList)
        setSelectedStock((prev) => {
          const next = prev ?? (stockList.length > 0 ? stockList[0] : null)
          console.log('Setting selectedStock:', next?.symbol, 'prev was:', prev?.symbol)
          return next
        })
      } else {
        const loadError = new Error('Failed to load stocks')
        setPageInitError(loadError)
        throw loadError
      }



      return true
    } finally {
      console.log('fetchOrdersPage complete, setting stocksLoading false')
      setStocksLoading(false)
    }
  }, [])
  const { loading: pageLoading, error: pageError, retry } = usePageData({
    key: 'orders-page',
    fetcher: fetchOrdersPage,
    staleTime: 0 // Force refresh every time to ensure state is set
  })

  // Debug logging
  console.log('Render state:', { stocksLength: stocks.length, selectedStock: selectedStock?.symbol, stocksLoading, pageLoading })

  // ── Pre-select stock from URL ?ticker= param ────────────────────────────────
  useEffect(() => {
    const ticker = searchParams.get('ticker')
    if (!ticker) return
    if (!stocks.length) return
    const match = stocks.find(s => s.symbol === ticker)
    if (match) setSelectedStock(match)
  }, [searchParams, stocks])

  const { user, brokerStatus } = useAuth()
  const brokerConnected = Boolean(brokerStatus?.connected)

  useEffect(() => {
    pageTitleService.setTitleFromSearch('Orders', location.search)
  }, [location.search])

  if (pageError || pageInitError) return <ErrorState onRetry={retry} message={(pageError || pageInitError)?.message} />

  return (
    <div className="l-page tl-order-page">
      <div className="container orders">
        <PageIdentity title="Trade stocks" description="Choose a stock, review the available balance and inspect the order details before submitting. Prices and execution times may change." />

        <header className="orders-header">
          <p>{paperContext?.portfolio?.name ?? 'Simulated paper account'} · no real money</p>
          <p>Available cash: {paperContext ? `$${paperContext.availableCash.toFixed(2)}` : '—'}</p>
        </header>

        {/* 2-column layout */}
        <div className="orders-grid">

          {/* ── Left column: stock selector + context panels ── */}
          <section className="orders-col">

            {/* Stock selector */}
            <article className="card card-pad-sm">
              <div className="panel-header">
                <div className="flex-1">
                  <SearchableDropdown
                    stocks={stocks}
                    selectedStock={selectedStock}
                    onSelect={setSelectedStock}
                    placeholder={stocksLoading ? "Loading stocks..." : "Search symbols or companies..."}
                    disabled={stocksLoading}
                  />
                </div>
                <div className="text-right">
                  {stocksLoading ? (
                    <div className="quote">
                      <div className="skeleton-block" style={{ height: 24, width: 80 }} />
                      <div className="skeleton-block" style={{ height: 18, width: 60, marginTop: 4 }} />
                    </div>
                  ) : (
                    <div className="quote">
                      <div className="quote-price">
                        ${displayStock ? displayStock.price.toFixed(2) : '0.00'}
                      </div>
                      <div className={`quote-change ${(displayStock?.change ?? 0) >= 0 ? 'text-positive' : 'text-negative'}`}>
                        {displayStock && Number.isFinite(displayStock.change)
                          ? `${displayStock.change >= 0 ? '+' : ''}${displayStock.change.toFixed(2)}%`
                          : '—'}
                      </div>
                    </div>
                  )}
                  {(() => {
                    if (quoteError && lastGoodQuote) {
                      const freshness = getQuoteFreshness(lastQuoteTime)
                      return (
                        <div className="text-xs font-500 text-negative">
                          {`Delayed • last updated ${freshness.ageSeconds}s ago`}
                        </div>
                      )
                    }

                    if (quoteError) {
                      return (
                        <div className="text-xs font-500 text-negative">
                          Live quote unavailable
                        </div>
                      )
                    }

                    if (displayStock?.timestamp) {
                      const freshness = getQuoteFreshness(new Date(displayStock.timestamp).getTime())
                      const freshnessClass =
                        freshness.state === 'live'
                          ? 'text-positive'
                          : freshness.state === 'fresh'
                            ? 'text-warning'
                            : 'text-muted'

                      return (
                        <div className={`text-xs font-500 ${freshnessClass}`}>
                          {freshness.label}
                        </div>
                      )
                    }

                    return null
                  })()}
                </div>
              </div>
              <div className="quote-meta">
                <div><span className="muted">Vol:</span> {displayStock?.volume ?? 'N/A'}</div>
                <div><span className="muted">Mkt Cap:</span> {selectedStock?.marketCap ?? 'N/A'}</div>
                <div className={marketStatus === 'CLOSED' ? 'text-negative' : 'text-positive'}>{marketStatus}</div>
              </div>

              {/* Bootstrap error banner — shown when the alpha engine is offline */}
              {bootstrapError && (
                <div className="alert alert-warn mt-3 row text-xs">
                  <span>{bootstrapError}. Showing cached prices.</span>
                  <button
                    className="btn btn-xs btn-ghost"
                    onClick={refreshBootstrap}
                  >
                    Retry
                  </button>
                </div>
              )}
            </article>
            <PriceChart
              selectedStock={selectedStock}
              priceHistory={priceHistory}
              priceRange={priceRange}
              chartRange={chartRange}
              onRangeChange={setChartRange}
              bootstrapData={bootstrapData}
              loading={chartLoading}
              nextOpen={nextOpen}
            />
            <CompanyPanel selectedStock={selectedStock} bootstrapData={bootstrapData} loading={bootstrapLoading} />
            <TickerStatsPanel selectedStock={selectedStock} bootstrapData={bootstrapData} loading={bootstrapLoading} />
            <AlphaPanel selectedStock={selectedStock} explainability={bootstrapData?.alpha} loading={bootstrapLoading} />

            <div className="mt-3">
              <EngineSignalsPanel selectedStock={selectedStock} />
            </div>
            {/* Ported from Asset.jsx: templates + research + recommendation + engine signals */}
            <div className="mt-3">
              <TopTemplatesPanel selectedStock={selectedStock} user={user} />
            </div>
          </section>

          {/* ── Right column: order ticket + ownership + recent trades ── */}
          <section className="orders-col">
            {stocksLoading || !selectedStock ? (
              <article className="card card-pad-sm">
                <div className="skeleton-block" style={{ height: 200, width: '100%' }} />
              </article>
            ) : (
              <PaperOrderTicket
                symbol={selectedStock.symbol}
                name={selectedStock.name}
                onRecorded={refreshPaperAccount}
                onStatusChange={refreshPaperAccount}
              />
            )}
            <OwnershipPanel selectedStock={selectedStock} bootstrapData={bootstrapData} loading={bootstrapLoading} />
            <SchedulingAndBotsPanel
              selectedStock={selectedStock}
              brokerConnected={brokerConnected}
            />
            {user && <PendingOrdersWidget />}
            <RecentExecutions selectedStock={selectedStock} bootstrapData={bootstrapData} />

            <div className="mt-3">
              <ResearchPanel selectedStock={selectedStock} />
            </div>
            <div className="mt-3">
              <RecommendationPanel selectedStock={selectedStock} bootstrapData={bootstrapData} loading={bootstrapLoading} />
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
