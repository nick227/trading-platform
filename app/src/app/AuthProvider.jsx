import { setWatchlistAccount } from '../utils/watchlist'
import { setResourceAccount } from '../data/resource'
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import {
  getSessionUser,
  loginWithCredentials,
  registerWithCredentials,
  logoutFromServer,
  saveBrokerCredentials,
  disconnectBroker as disconnectBrokerAPI,
  getBrokerStatus,
  resetPassword as resetPasswordAPI,
} from '../api/profileClient'

const AuthCtx = createContext({ user: null })

export function AuthProvider({ children }) {
  const [user,          setUser]          = useState(null)
  const [brokerStatus,  setBrokerStatus]  = useState(null) // { connected, paper, status }
  const [sessionLoading, setSessionLoading] = useState(true)
  // Distinguishes "not known yet" / "request failed" from "no account connected".
  const [brokerStatusLoading, setBrokerStatusLoading] = useState(true)
  const [brokerStatusError, setBrokerStatusError] = useState(false)

  // Account-scoped data (watchlist, shared resources) follows the session: a switch drops the old account's.
  useEffect(() => {
    if (sessionLoading) return
    setWatchlistAccount(user?.id)
    setResourceAccount(user?.id)
  }, [user?.id, sessionLoading])

  const loadBrokerStatus = useCallback(async () => {
    setBrokerStatusLoading(true)
    setBrokerStatusError(false)
    try {
      const status = await getBrokerStatus()
      setBrokerStatus(status)
      return status
    } catch {
      setBrokerStatusError(true)
      return null
    } finally {
      setBrokerStatusLoading(false)
    }
  }, [])

  // Restore session from httpOnly cookie on mount
  useEffect(() => {
    getSessionUser()
      .then(u => {
        if (u) {
          setUser(u)
          loadBrokerStatus()
        } else {
          setBrokerStatusLoading(false)
        }
      })
      .catch(() => setBrokerStatusLoading(false))
      .finally(() => setSessionLoading(false))
  }, [loadBrokerStatus])

  // Stable actions: consumers can list them as effect dependencies without re-running.
  const login = useCallback(async (email, password) => {
    const u = await loginWithCredentials(email, password)
    setUser(u)
    loadBrokerStatus()
    return u
  }, [loadBrokerStatus])

  const register = useCallback(async (email, password, fullName) => {
    await registerWithCredentials(email, password, fullName)
    // Registration creates the account but no session; sign in so the session cookie exists
    // before any authenticated request (otherwise every call after sign-up returns 401).
    const u = await loginWithCredentials(email, password)
    setUser(u)
    loadBrokerStatus()
    return u
  }, [loadBrokerStatus])

  const logout = useCallback(async () => {
    await logoutFromServer().catch(() => {})
    setUser(null)
    setBrokerStatus(null)
    setBrokerStatusError(false)
    setBrokerStatusLoading(false)
  }, [])

  const saveAlpacaKeys = useCallback(async (apiKey, apiSecret, paper = true) => {
    const result = await saveBrokerCredentials(apiKey, apiSecret, paper)
    await loadBrokerStatus()
    return result
  }, [loadBrokerStatus])

  const disconnectBroker = useCallback(async () => {
    const result = await disconnectBrokerAPI()
    await loadBrokerStatus()
    return result
  }, [loadBrokerStatus])

  // The value changes only when session or broker state does, so consumers re-render only then.
  const value = useMemo(() => ({
    user,
    brokerStatus,
    brokerStatusLoading,
    brokerStatusError,
    sessionLoading,
    login,
    register,
    logout,
    saveAlpacaKeys,
    disconnectBroker,
    refreshBrokerStatus: loadBrokerStatus,
    resetPassword: resetPasswordAPI,
  }), [user, brokerStatus, brokerStatusLoading, brokerStatusError, sessionLoading, login, register, logout, saveAlpacaKeys, disconnectBroker, loadBrokerStatus])

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}

export const useAuth = () => useContext(AuthCtx)
