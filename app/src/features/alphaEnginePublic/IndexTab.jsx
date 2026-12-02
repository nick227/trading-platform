import { useAuth } from '../../app/AuthProvider'
import MyStocksTab from './MyStocksTab'
import LookupTab from './LookupTab'

/** /alpha-engine: My stocks when signed in, Stock lookup for guests. */
export default function IndexTab() {
  const { user, sessionLoading } = useAuth() ?? {}
  if (sessionLoading) return <div className="aep-skeleton" aria-hidden="true" />
  return user ? <MyStocksTab /> : <LookupTab />
}
