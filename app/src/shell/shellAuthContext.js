import { createContext, useContext } from 'react'

export const ShellAuthCtx = createContext({
  user: null,
  loading: true,
  login: async () => null,
  logout: async () => {},
  setShellUser: () => {},
  refreshUser: async () => null,
})

export function useShellAuth() {
  return useContext(ShellAuthCtx)
}
