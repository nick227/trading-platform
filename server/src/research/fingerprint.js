import { createHash } from 'node:crypto'

const SKIP = new Set(['id', 'frozen_at', 'spec_sha256', 'owner_id', 'ownerId'])

export function canonicalConfiguration(configuration) {
  const out = {}
  for (const key of Object.keys(configuration || {}).sort()) {
    if (!SKIP.has(key)) out[key] = configuration[key]
  }
  return out
}

export function datasetIds(configuration) {
  const ids = []
  for (const side of ['left', 'right']) {
    const datasetId = configuration?.[side]?.dataset_id
    if (datasetId) ids.push(datasetId)
  }
  for (const item of configuration?.collection || []) {
    if (item?.dataset_id) ids.push(item.dataset_id)
  }
  return ids
}

export function fingerprint(userId, operation, configuration, versions) {
  const body = {
    userId,
    operation,
    methodology: 'correlation/v2',
    configuration: canonicalConfiguration(configuration),
    datasetVersions: versions
  }
  return createHash('sha256').update(JSON.stringify(body)).digest('hex')
}

export function stripOwner(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body
  const { owner_id, ownerId, ...rest } = body
  if (rest.configuration && typeof rest.configuration === 'object') {
    const { owner_id: _a, ownerId: _b, ...configuration } = rest.configuration
    rest.configuration = configuration
  }
  return rest
}
