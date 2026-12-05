import { useAuth } from '../../app/AuthProvider'
import { isEngineAdmin } from './AlphaEngineLayout'
import AdminRoute from '../admin/AdminRoute'
import JobsTab from './JobsTab'
import OverviewTab from './OverviewTab'

/** /alpha-engine: Jobs for admins and operators, Scientific Overview for everyone else. */
export default function IndexTab() {
  const { user, sessionLoading } = useAuth() ?? {}
  if (sessionLoading) return <div className="aep-skeleton" aria-hidden="true" />
  return isEngineAdmin(user) ? <AdminRoute><JobsTab /></AdminRoute> : <OverviewTab />
}
