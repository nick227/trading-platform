import { Navigate, useLocation } from 'react-router-dom'

/**
 * The old Bots page was split: strategies are the public catalog, a person's programs live on their profile.
 * Keep its links working: a featured template opens that strategy's page, a symbol carries into the list.
 */
export default function LegacyBotsRedirect() {
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  const template = params.get('featured') || params.get('strategy') || params.get('template')
  const symbol = (params.get('symbol') || params.get('ticker') || '').trim().toUpperCase()
  const symbolQuery = symbol ? `?symbol=${encodeURIComponent(symbol)}` : ''
  if (template) return <Navigate to={`/strategies/${encodeURIComponent(template)}${symbolQuery}`} replace />
  if (symbol) return <Navigate to={`/strategies${symbolQuery}`} replace />
  if (location.hash === '#activity') return <Navigate to="/portfolio#activity" replace />
  return <Navigate to="/profile/programs" replace />
}
