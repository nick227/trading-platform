import { datasetIds, fingerprint, stripOwner } from './fingerprint.js'
import { httpError, publicJob } from './errors.js'
import {
  MAX_QUEUED_PER_USER, MAX_RESULT_BYTES, MAX_RUNNING_GLOBAL, MAX_RUNNING_PER_USER
} from './limits.js'
import { ownerFromUserId } from './ownerId.js'
import { newId, recoverJobs, serviceState } from './serviceState.js'
import { getStore } from './store.js'

export async function submitJob(userId, body) {
  const clean = stripOwner(body || {})
  const operation = clean.operation
  if (!['compare', 'discover'].includes(operation)) throw httpError(400, 'operation must be compare or discover')
  const configuration = clean.configuration || {}
  await recoverJobs()
  const versions = await currentVersions(userId, configuration)
  const digest = fingerprint(userId, operation, configuration, versions)
  const store = getStore()
  const active = await store.findJob(userId, digest, ['queued', 'running'])
  if (active) return publicJob(active, await serviceState())
  const cached = await store.findJob(userId, digest, ['completed'])
  if (cached) return publicJob(cached, await serviceState())
  if (await store.countJobs(userId, 'queued') >= MAX_QUEUED_PER_USER) {
    throw httpError(429, 'per-user queued job limit reached')
  }
  const job = await store.insertJob({
    id: newId('job'), userId, ownerId: ownerFromUserId(userId), operation, configuration,
    fingerprint: digest, datasetVersions: versions, status: 'queued',
    progress: { phase: 'queued' }, cancelRequested: false, resultId: null, error: null,
    claimedBy: null, heartbeatAt: null, createdAt: new Date(), startedAt: null, finishedAt: null
  })
  return publicJob(job, await serviceState())
}

export async function listJobs(userId) {
  await recoverJobs()
  const service = await serviceState()
  return { jobs: (await getStore().listJobs(userId)).map((job) => publicJob(job, service)), service }
}

export async function getJob(userId, jobId) {
  await recoverJobs()
  const job = await ownedJob(userId, jobId)
  return publicJob(job, await serviceState())
}

export async function cancelJob(userId, jobId) {
  const job = await ownedJob(userId, jobId)
  if (job.status === 'queued') {
    await getStore().updateJob(job.id, {
      status: 'cancelled', cancelRequested: true, finishedAt: new Date(),
      progress: { phase: 'cancelled' }
    })
  } else if (job.status === 'running') {
    await getStore().updateJob(job.id, { cancelRequested: true })
  }
  return publicJob(await getStore().getJob(jobId), await serviceState())
}

export async function readResult(userId, resultId) {
  const example = await getStore().getExample(resultId)
  if (example) return example.payload.result
  const result = await getStore().getResult(resultId)
  if (!result || result.userId !== userId) throw httpError(404, 'result not found')
  return result.payload
}

export async function deleteResult(userId, resultId) {
  if (await getStore().getExample(resultId)) throw httpError(403, 'starter examples are immutable')
  const ok = await getStore().deleteResult(userId, resultId)
  if (!ok) throw httpError(404, 'result not found')
  return { deleted: resultId }
}

export async function claimJob(workerId = 'local') {
  await recoverJobs()
  const store = getStore()
  const running = await store.listJobsByStatus('running')
  if (running.length >= MAX_RUNNING_GLOBAL) return null
  const busy = new Set(running.map((job) => job.userId))
  const discoverRunning = running.some((job) => job.operation === 'discover')
  for (const job of await store.listJobsByStatus('queued')) {
    if (busy.has(job.userId)) continue
    if (job.operation === 'discover' && (discoverRunning || running.length)) continue
    if (job.operation === 'compare' && discoverRunning) continue
    if (await store.countJobs(job.userId, 'running') >= MAX_RUNNING_PER_USER) continue
    const updated = await store.updateJob(job.id, {
      status: 'running', claimedBy: workerId, startedAt: new Date(),
      heartbeatAt: new Date(), progress: { phase: 'running' }
    })
    return {
      job_id: updated.id, owner_id: updated.ownerId, operation: updated.operation,
      configuration: updated.configuration, cancel_requested: updated.cancelRequested
    }
  }
  return null
}

export async function progressJob(jobId, progress) {
  const job = await getStore().getJob(jobId)
  if (!job) throw httpError(404, 'job not found')
  await getStore().updateJob(jobId, { heartbeatAt: new Date(), progress: progress || job.progress })
  return { cancel_requested: Boolean((await getStore().getJob(jobId)).cancelRequested) }
}

export async function completeJob(jobId, body) {
  const job = await getStore().getJob(jobId)
  if (!job) throw httpError(404, 'job not found')
  if (body.status === 'cancelled' || job.cancelRequested) {
    await getStore().updateJob(jobId, {
      status: 'cancelled', finishedAt: new Date(), progress: { phase: 'cancelled' }
    })
    return { status: 'cancelled' }
  }
  if (body.status === 'failed') {
    await getStore().updateJob(jobId, {
      status: 'failed', error: body.error || 'research failed', finishedAt: new Date()
    })
    return { status: 'failed' }
  }
  const payload = body.result
  const bytes = Buffer.byteLength(JSON.stringify(payload || {}))
  if (!payload || bytes > MAX_RESULT_BYTES) throw httpError(413, 'result payload exceeds limit')
  const resultId = body.result_id || jobId
  await getStore().putResult({
    id: resultId, userId: job.userId, jobId, fingerprint: job.fingerprint,
    payload, bytes, createdAt: new Date()
  })
  await getStore().updateJob(jobId, {
    status: 'completed', resultId, finishedAt: new Date(), progress: { phase: 'write' }
  })
  return { status: 'completed', result_id: resultId }
}

async function ownedJob(userId, jobId) {
  const job = await getStore().getJob(jobId)
  if (!job || job.userId !== userId) throw httpError(404, 'job not found')
  return job
}

async function currentVersions(userId, configuration) {
  const snapshot = await getStore().getCatalog()
  const versions = { catalog_published_at: snapshot?.published_at || null, private: {} }
  for (const datasetId of datasetIds(configuration)) {
    if (!String(datasetId).startsWith('user:')) continue
    const row = await getStore().getPrivate(userId, datasetId)
    if (!row) throw httpError(400, `unknown dataset ${datasetId}`)
    versions.private[datasetId] = row.version
  }
  return versions
}
