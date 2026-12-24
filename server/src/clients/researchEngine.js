function researchUrl() {
  return process.env.RESEARCH_URL ?? 'http://localhost:8091'
}
function internalKey() {
  return process.env.INTERNAL_READ_KEY
}
function fetchTimeoutMs() {
  return Number(process.env.RESEARCH_FETCH_TIMEOUT_MS ?? 15_000)
}
function uploadTimeoutMs() {
  return Number(process.env.RESEARCH_UPLOAD_TIMEOUT_MS ?? 60_000)
}

function stripOwner(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body
  const { owner_id, ownerId, ...rest } = body
  if (rest.configuration && typeof rest.configuration === 'object') {
    const { owner_id: _a, ownerId: _b, ...configuration } = rest.configuration
    rest.configuration = configuration
  }
  return rest
}

export async function researchFetch(path, { method = 'GET', userId, body, query, upload = false } = {}) {
  const url = new URL(path, researchUrl())
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
    }
  }
  const headers = { 'Content-Type': 'application/json' }
  if (internalKey()) headers['X-Internal-Key'] = internalKey()
  if (userId) headers['X-Research-User'] = userId
  const timeout = upload ? uploadTimeoutMs() : fetchTimeoutMs()
  let response
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(stripOwner(body)),
      signal: Number.isFinite(timeout) && timeout > 0 ? AbortSignal.timeout(timeout) : undefined
    })
  } catch (error) {
    const err = new Error('Research API unreachable')
    err.statusCode = 502
    err.cause = error
    throw err
  }
  const text = await response.text()
  let payload = null
  try { payload = text ? JSON.parse(text) : null } catch { payload = { error: text } }
  if (!response.ok) {
    const err = new Error(payload?.error || payload?.detail || `Research API ${response.status}`)
    err.statusCode = response.status
    err.body = payload
    throw err
  }
  return payload
}
