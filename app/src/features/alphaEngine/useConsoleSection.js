import { useEffect, useState } from 'react'
import { get } from '../../api/client'

function clean(params) {
  const out = {}
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== '' && value !== undefined && value !== null) out[key] = value
  }
  return out
}

export function useConsoleSection(section, params) {
  const [nonce, setNonce] = useState(0)
  const [state, setState] = useState({ loading: true, error: null, data: null })
  const serialized = JSON.stringify(clean(params))

  useEffect(() => {
    let live = true
    setState((current) => ({ ...current, loading: true, error: null }))
    get(`/alpha-engine/console/${section}`, JSON.parse(serialized))
      .then((data) => {
        if (live) setState({ loading: false, error: null, data })
      })
      .catch((error) => {
        if (live) setState({ loading: false, error, data: null })
      })
    return () => {
      live = false
    }
  }, [section, serialized, nonce])

  return { ...state, retry: () => setNonce((value) => value + 1) }
}
