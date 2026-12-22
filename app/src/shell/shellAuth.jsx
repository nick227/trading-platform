import { useCallback, useMemo, useState } from 'react'
import { useAuth } from '../v2/auth.jsx'
import { getSessionUser } from '../api/shellClient.js'
import { ShellAuthCtx } from './shellAuthContext.js'

export function ShellAuthProvider({ children }) {
  const baseAuth = useAuth()
  const [overrideUser, setOverrideUser] = useState(undefined)

  const user = overrideUser !== undefined ? overrideUser : baseAuth.user

  const login = useCallback(async (email, password) => {
    const result = await baseAuth.login(email, password)
    if (result?.requiresTwoFactor) {
      setOverrideUser(null)
      return result
    }
    setOverrideUser(result)
    return result
  }, [baseAuth])

  const logout = useCallback(async () => {
    await baseAuth.logout()
    setOverrideUser(null)
  }, [baseAuth])

  const setShellUser = useCallback((nextUser) => {
    setOverrideUser(nextUser)
  }, [])

  const refreshUser = useCallback(async () => {
    const fresh = await getSessionUser()
    setOverrideUser(fresh ?? null)
    return fresh ?? null
  }, [])

  const value = useMemo(
    () => ({
      user,
      loading: baseAuth.loading,
      login,
      logout,
      setShellUser,
      refreshUser,
    }),
    [user, baseAuth.loading, login, logout, setShellUser, refreshUser]
  )

  return <ShellAuthCtx.Provider value={value}>{children}</ShellAuthCtx.Provider>
}
