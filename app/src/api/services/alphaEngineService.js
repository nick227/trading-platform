// Alpha Engine requests through the backend proxy (/api/engine). Caching and polling belong to
// the shared resource store (src/data); this module only fetches.

const BASE_URL = '/api/engine'
const TIMEOUT_MS = 5000

export class AlphaEngineError extends Error {
  constructor(message, status, type = 'network') {
    super(message)
    this.name = 'AlphaEngineError'
    this.status = status
    this.type = type // 'network', 'timeout', 'stale_data', 'degraded_mode'
  }
}

// The request ends at the timeout or when the caller aborts, whichever comes first.
function requestSignal(callerSignal) {
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  if (!callerSignal) return timeout
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([timeout, callerSignal])
  return callerSignal
}

export async function alphaFetch(endpoint, options = {}) {
  const { signal: callerSignal, headers, ...rest } = options
  try {
    const response = await fetch(`${BASE_URL}${endpoint}`, {
      ...rest,
      headers: { 'Content-Type': 'application/json', ...headers },
      signal: requestSignal(callerSignal)
    })

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}))
      const errorType = response.status === 408 ? 'timeout'
        : response.status >= 500 ? 'degraded_mode'
          : response.status === 404 ? 'stale_data' : 'network'
      throw new AlphaEngineError(errorData.error || `HTTP ${response.status}: ${response.statusText}`, response.status, errorType)
    }

    const json = await response.json()
    const data = json?.success === true && 'data' in json ? json.data : json
    if (data && typeof data === 'object') {
      data._source = 'alpha-engine'
      data._cachedAt = Date.now()
      data._freshness = 'live'
    }
    return data
  } catch (error) {
    // The caller cancelled: let it see an abort, not a failure.
    if (callerSignal?.aborted) throw error
    if (error.name === 'AbortError' || error.name === 'TimeoutError') {
      throw new AlphaEngineError('Request timeout', 408, 'timeout')
    }
    if (error instanceof AlphaEngineError) throw error
    throw new AlphaEngineError(`Network error: ${error.message}`, 0, 'network')
  }
}
