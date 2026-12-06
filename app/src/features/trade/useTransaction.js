import { get } from '../../api/client'
import { useResource } from '../../data/useResource'
import { normalizeValuation } from '../home/homeApi'
import { loadStockDashboard, stockDashboardKey } from '../assets/stockData'

function readPrice(quote, stats) {
  const price = Number(quote?.price ?? quote?.last ?? stats?.price)
  const change = Number(quote?.dailyChangePct ?? quote?.changePct ?? quote?.change ?? stats?.dayChangePct)
  return {
    price: Number.isFinite(price) ? price : null,
    change: Number.isFinite(change) ? change : null
  }
}

export function useTransaction(symbol) {
  const dashboard = useResource(symbol ? stockDashboardKey(symbol) : null, ({ signal }) => loadStockDashboard(symbol, { signal }))
  const valuationRes = useResource(symbol ? 'account/valuation' : null, ({ signal }) => get('/account/valuation', {}, { signal }), { scope: 'account' })

  const data = dashboard.data
  const quote = data?.quote ?? null
  const stats = data?.stats ?? null
  const company = data?.company ?? null
  const error = dashboard.error
    ? (dashboard.error.message || 'Stock data is unavailable.')
    : data && !quote && !company ? 'Stock data is unavailable.' : null

  const raw = valuationRes.data
  const valuation = raw ? normalizeValuation(raw) : null
  const name = company?.name || company?.companyName || company?.shortName || symbol
  return {
    ...readPrice(quote, stats),
    name,
    cash: valuation?.availableCash ?? valuation?.cash ?? null,
    portfolioId: raw?.defaultPaperPortfolioId ?? raw?.data?.defaultPaperPortfolioId ?? null,
    pricePending: Boolean(symbol) && dashboard.loading,
    cashPending: Boolean(symbol) && valuationRes.loading,
    error
  }
}
