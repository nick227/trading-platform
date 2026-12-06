import { Navigate, useLocation, useParams } from 'react-router-dom'
import { botPath } from '../features/community/paths'

/** Bots were once called programs; old links keep working. */
export function LegacyProfileBotRedirect() {
  const { handle, botSlug } = useParams()
  return <Navigate to={botPath(handle, botSlug)} replace />
}

/** Redirect that keeps query and section anchor. */
export function KeepQueryRedirect({ to }) {
  const location = useLocation()
  return <Navigate to={`${to}${location.search}${location.hash}`} replace />
}
