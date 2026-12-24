import { MAX_PRIVATE_BYTES, MAX_PRIVATE_DATASETS, MAX_UPLOAD_BYTES, TASK_WAIT_MS } from './limits.js'
import { httpError } from './errors.js'
import { ownerFromUserId } from './ownerId.js'
import { newId, serviceState } from './serviceState.js'
import { getStore } from './store.js'
import { stripOwner } from './fingerprint.js'

export async function listDatasets(userId, query = {}) {
  const store = getStore()
  const snapshot = await store.getCatalog()
  const catalog = snapshot?.catalog || {
    datasets: [], private: [], n_eligible: 0, n_excluded: 0,
    research_period: { start: query.start || '2015-07-01', end: query.end || '2023-11-30' }
  }
  const privateRows = await store.listPrivate(userId)
  return {
    ...catalog,
    private: privateRows.map((row) => ({
      dataset_id: row.id, title: row.title, version: row.version,
      frequency: row.metadata?.frequency, knowable: row.metadata?.knowable
    })),
    catalog_status: snapshot ? 'ready' : 'pending',
    service: await serviceState()
  }
}

export async function inspectDataset(userId, datasetId) {
  const owned = await getStore().getPrivate(userId, datasetId)
  if (owned) return owned.metadata
  const snapshot = await getStore().getCatalog()
  const detail = snapshot?.details?.[datasetId]
  if (!detail) throw httpError(404, 'dataset not found')
  return detail
}

export async function previewDataset(userId, datasetId) {
  const owned = await getStore().getPrivate(userId, datasetId)
  if (owned) return owned.preview
  const snapshot = await getStore().getCatalog()
  const preview = snapshot?.previews?.[datasetId]
  if (!preview) throw httpError(404, 'dataset not found')
  return preview
}

export async function runUploadTask(userId, kind, body, datasetId = null) {
  const clean = stripOwner(body || {})
  assertUpload(clean)
  if (kind === 'import') await assertQuota(userId, clean)
  const task = await getStore().createTask({
    id: newId('task'), userId, ownerId: ownerFromUserId(userId), kind,
    datasetId, body: clean, status: 'queued', result: null, error: null,
    createdAt: new Date(), claimedAt: null
  })
  return waitForTask(task.id)
}

export async function renamePrivate(userId, datasetId, title) {
  const owned = await getStore().getPrivate(userId, datasetId)
  if (!owned) throw httpError(404, 'dataset not found')
  return runUploadTask(userId, 'rename', { title }, datasetId)
}

export async function deletePrivate(userId, datasetId) {
  const owned = await getStore().getPrivate(userId, datasetId)
  if (!owned) throw httpError(404, 'dataset not found')
  await cancelJobsUsing(userId, datasetId)
  await getStore().deletePrivate(userId, datasetId)
  await getStore().createTask({
    id: newId('task'), userId, ownerId: ownerFromUserId(userId), kind: 'delete',
    datasetId, body: {}, status: 'queued', result: null, error: null,
    createdAt: new Date(), claimedAt: null
  })
  return { deleted: datasetId }
}

async function waitForTask(taskId) {
  const deadline = Date.now() + TASK_WAIT_MS
  while (Date.now() < deadline) {
    const task = await getStore().getTask(taskId)
    if (task.status === 'completed') {
      await getStore().deleteTask(taskId)
      return task.result
    }
    if (task.status === 'failed') {
      await getStore().deleteTask(taskId)
      throw httpError(400, task.error || 'import failed')
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  const service = await serviceState()
  const message = service.worker === 'offline'
    ? 'Research service unavailable'
    : 'Research import is still queued'
  throw httpError(503, message, { body: { error: message, service } })
}

function assertUpload(body) {
  const content = body.content || ''
  const bytes = body.encoding === 'base64'
    ? Math.ceil(content.length * 0.75)
    : Buffer.byteLength(String(content))
  if (bytes > MAX_UPLOAD_BYTES) throw httpError(413, 'upload exceeds 10 MB')
}

async function assertQuota(userId, body) {
  const rows = await getStore().listPrivate(userId)
  if (rows.length >= MAX_PRIVATE_DATASETS) throw httpError(429, 'private dataset quota reached')
  const used = rows.reduce((sum, row) => sum + (row.bytes || 0), 0)
  const content = body.content || ''
  const bytes = body.encoding === 'base64' ? Math.ceil(content.length * 0.75) : Buffer.byteLength(String(content))
  if (used + bytes > MAX_PRIVATE_BYTES) throw httpError(429, 'private storage quota reached')
}

async function cancelJobsUsing(userId, datasetId) {
  const jobs = await getStore().listJobs(userId)
  for (const job of jobs) {
    if (!['queued', 'running'].includes(job.status)) continue
    const ids = JSON.stringify(job.configuration)
    if (!ids.includes(datasetId)) continue
    if (job.status === 'queued') {
      await getStore().updateJob(job.id, {
        status: 'cancelled', cancelRequested: true, finishedAt: new Date(),
        progress: { phase: 'cancelled' }
      })
    } else {
      await getStore().updateJob(job.id, { cancelRequested: true })
    }
  }
}
