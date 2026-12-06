import { alphaFetch } from '../../api/services/alphaEngineService.js'

// Stock reads shared by the stock page and the trade page (one request, one cached answer).
export const stockDashboardKey = symbol => `stocks/${symbol}/dashboard`
export const loadStockDashboard = (symbol, { signal } = {}) =>
  alphaFetch(`/ticker/${encodeURIComponent(symbol)}/dashboard?interval=1D`, { signal })

export const stockHistoryKey = (symbol, range) => `stocks/${symbol}/history/${range}`
export const loadStockHistory = (symbol, range, { signal } = {}) =>
  alphaFetch(`/api/history/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}&interval=1D`, { signal })
