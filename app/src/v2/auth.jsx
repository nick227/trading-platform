import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { getSessionUser, loginWithCredentials, logoutFromServer } from '../api/profileClient.js'

const AuthCtx = createContext({ user: null, loading: true })

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    getSessionUser().then((u) => setUser(u ?? null)).catch(() => setUser(null)).finally(() => setLoading(false))
  }, [])

  const login = useCallback(async (email, password) => {
    const u = await loginWithCredentials(email, password)
    if (!u?.requiresTwoFactor) setUser(u)
    return u
  }, [])

  const logout = useCallback(async () => {
    await logoutFromServer().catch(() => {})
    setUser(null)
  }, [])

  const value = useMemo(() => ({ user, loading, login, logout }), [user, loading, login, logout])
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}

export const useAuth = () => useContext(AuthCtx)
