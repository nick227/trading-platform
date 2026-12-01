import { Navigate, useLocation } from 'react-router-dom'

/** Older stock links open the Stocks directory. A symbol opens that company. */
export function resolveLegacyStockDestination(search = '') {
  const params = new URLSearchParams(search)
  const symbol = (params.get('symbol') || params.get('ticker') || '').trim().toUpperCase()
  if (symbol) return `/assets/${encodeURIComponent(symbol)}`
  return '/assets'
}

export default function LegacyStocksRedirect() {
  const location = useLocation()
  return <Navigate to={resolveLegacyStockDestination(location.search)} replace />
}
