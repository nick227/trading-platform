import { AuthProvider, useAuth } from './v2/auth.jsx'
import { Login } from './v2/Login.jsx'
import { CalendarApp } from './v2/CalendarApp.jsx'

function Gate() {
  const { user, loading } = useAuth()
  if (loading) return <div className="boot">Loading…</div>
  return user ? <CalendarApp /> : <Login />
}

export default function App() {
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  )
}
