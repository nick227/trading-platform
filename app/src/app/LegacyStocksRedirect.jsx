import { Navigate, useLocation } from 'react-router-dom'

/** Older stock links open the Stocks directory. A symbol opens that company. */
export function resolveLegacyStockDestination(search = '') {
  const params = new URLSearchParams(search)
  const symbol = (params.get('symbol') || params.get('ticker') || '').trim().toUpperCase()
  const sector = (params.get('sector') || '').trim()
  if (symbol) return `/assets/${encodeURIComponent(symbol)}`
  if (!sector) return '/assets'
  return `/assets?sector=${encodeURIComponent(sector)}`
}

export default function LegacyStocksRedirect() {
  const location = useLocation()
  return <Navigate to={resolveLegacyStockDestination(location.search)} replace />
}
