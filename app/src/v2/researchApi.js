// Client for /api/research/* endpoints. Uses a lightweight local fetch helper so structured top-level
// fields such as `service` on 503/offline responses are preserved without modifying api/client.js.

function buildResearchUrl(path, params = {}) {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3001'
  const envUrl = typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL
    ? import.meta.env.VITE_API_URL
    : (typeof process !== 'undefined' && process.env?.VITE_API_URL ? process.env.VITE_API_URL : null)
  const baseUrl = (envUrl || `${origin}/api`).replace(/\/$/, '')
  const url = new URL(`${baseUrl}${path}`)
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null && val !== '') url.searchParams.append(key, String(val))
  }
  return url.toString()
}

async function researchRequest(path, { method = 'GET', params = {}, body, signal } = {}) {
  const init = {
    method,
    credentials: 'include',
    signal,
  }
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' }
    init.body = JSON.stringify(body)
  }
  const response = await fetch(buildResearchUrl(path, params), init)
  if (response.status === 204) return null
  let payload = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!response.ok) {
    const serverMessage =
      payload?.error?.message
      ?? (typeof payload?.error === 'string' ? payload.error : null)
      ?? payload?.service?.message
      ?? `Request failed (${response.status})`
    const error = new Error(serverMessage)
    error.status = response.status
    error.code = payload?.error?.code ?? null
    error.service = payload?.service ?? null
    error.details = payload
    throw error
  }
  return payload?.data ?? payload
}

function normalizeDatasetList(payload) {
  const rawCatalog = Array.isArray(payload?.datasets) ? payload.datasets : []
  const rawPrivate = Array.isArray(payload?.private) ? payload.private : []
  const byId = new Map()

  for (const row of rawCatalog) {
    if (!row?.dataset_id) continue
    const isPrivate = row.visibility === 'private' || String(row.dataset_id).startsWith('user:')
    byId.set(row.dataset_id, {
      ...row,
      visibility: isPrivate ? 'private' : 'catalog',
      eligible: row.eligible !== false,
    })
  }

  for (const row of rawPrivate) {
    if (!row?.dataset_id) continue
    const existing = byId.get(row.dataset_id)
    if (existing) {
      byId.set(row.dataset_id, {
        ...existing,
        ...row,
        name: existing.name || row.title || row.name,
        visibility: 'private',
        eligible: existing.eligible !== false,
      })
    } else {
      byId.set(row.dataset_id, {
        ...row,
        name: row.title || row.name,
        visibility: 'private',
        eligible: row.eligible !== false,
      })
    }
  }

  const datasets = Array.from(byId.values()).sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1
    if (a.visibility !== b.visibility) return a.visibility === 'private' ? -1 : 1
    const nameA = String(a.name || a.title || a.dataset_id).toLowerCase()
    const nameB = String(b.name || b.title || b.dataset_id).toLowerCase()
    return nameA.localeCompare(nameB)
  })

  return {
    datasets,
    service: payload?.service ?? null,
    catalogStatus: payload?.catalog_status ?? 'ready',
    researchPeriod: payload?.research_period ?? null,
  }
}

function normalizePreviewPayload(payload) {
  if (payload?.preview_error) {
    return {
      points: [],
      totalCount: Number(payload?.n ?? 0) || 0,
      isPartialPreview: false,
      sampledEvery: null,
      error: payload.preview_error,
    }
  }

  const series = payload?.series
  if (Array.isArray(series?.dates) && Array.isArray(series?.values) && series.dates.length > 0) {
    const points = []
    for (let i = 0; i < series.dates.length; i += 1) {
      const value = series.values[i]
      if (value == null || Number.isNaN(Number(value))) continue
      points.push({ date: String(series.dates[i]).slice(0, 10), value: Number(value) })
    }
    const totalCount = Number(payload?.n ?? points.length) || points.length
    return {
      points,
      totalCount,
      isPartialPreview: false,
      sampledEvery: Number(series.sampled_every ?? 1) || 1,
      error: null,
    }
  }

  const rows = Array.isArray(payload?.preview_rows) ? payload.preview_rows : []
  const points = []
  for (const row of rows) {
    const rawValue = row?.value
    if (rawValue == null || rawValue === '' || Number.isNaN(Number(rawValue))) continue
    const date = String(row?.applies_at ?? row?.date ?? '').slice(0, 10)
    if (!date) continue
    points.push({ date, value: Number(rawValue) })
  }
  const totalCount = Number(payload?.n ?? points.length) || points.length
  return {
    points,
    totalCount,
    isPartialPreview: points.length > 0 && totalCount > points.length,
    sampledEvery: null,
    error: null,
  }
}

export async function getResearchStatus({ signal } = {}) {
  return researchRequest('/research/status', { signal })
}

export async function listResearchDatasets(params = {}, { signal } = {}) {
  const payload = await researchRequest('/research/datasets', { params, signal })
  return normalizeDatasetList(payload)
}

export async function inspectResearchDataset(datasetId, { signal } = {}) {
  return researchRequest(`/research/datasets/${encodeURIComponent(datasetId)}`, { signal })
}

export async function previewResearchDataset(datasetId, entity = '', { signal } = {}) {
  const payload = await researchRequest(`/research/datasets/${encodeURIComponent(datasetId)}/preview`, {
    params: entity ? { entity } : {},
    signal,
  })
  return normalizePreviewPayload(payload)
}

export async function listResearchExamples({ signal } = {}) {
  const payload = await researchRequest('/research/examples', { signal })
  return Array.isArray(payload?.examples) ? payload.examples : []
}

export async function getResearchExample(exampleId, { signal } = {}) {
  return researchRequest(`/research/examples/${encodeURIComponent(exampleId)}`, { signal })
}

export async function submitResearchJob(operation, configuration) {
  return researchRequest('/research/jobs', {
    method: 'POST',
    body: { operation, configuration },
  })
}

export async function getResearchJob(jobId, { signal } = {}) {
  return researchRequest(`/research/jobs/${encodeURIComponent(jobId)}`, { signal })
}

export async function cancelResearchJob(jobId) {
  return researchRequest(`/research/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
  })
}

export async function getResearchResult(resultId, { signal } = {}) {
  return researchRequest(`/research/results/${encodeURIComponent(resultId)}`, { signal })
}

export async function previewDatasetUpload(body) {
  return researchRequest('/research/datasets/preview', {
    method: 'POST',
    body,
  })
}

export async function importDatasetUpload(body) {
  return researchRequest('/research/datasets', {
    method: 'POST',
    body,
  })
}

export async function renamePersonalDataset(datasetId, title) {
  return researchRequest(`/research/datasets/${encodeURIComponent(datasetId)}`, {
    method: 'PATCH',
    body: { title },
  })
}
