import { AuthProvider } from './app/AuthProvider'
import { AppShell } from './app/AppShell'

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  )
}
