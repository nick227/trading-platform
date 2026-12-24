import { httpError } from './errors.js'
import { getStore } from './store.js'

export async function publishCatalog(payload) {
  await getStore().putCatalog(payload)
  return { published: true, datasets: payload?.catalog?.datasets?.length || 0 }
}

export async function publishExamples(payload) {
  const rows = (payload.examples || []).map((example) => ({
    id: example.id, title: example.title, publishedAt: new Date(),
    payload: {
      result: example.result, configuration: example.configuration,
      supported: example.supported, unsupported: example.unsupported
    }
  }))
  await getStore().putExamples(rows)
  return { published: rows.length }
}

export async function claimTask() {
  const task = await getStore().claimTask()
  if (!task) return null
  return {
    task_id: task.id, owner_id: task.ownerId, kind: task.kind,
    dataset_id: task.datasetId, body: task.body
  }
}

export async function completeTask(taskId, body) {
  const store = getStore()
  const task = await store.getTask(taskId)
  if (!task) throw httpError(404, 'task not found')
  if (!body.ok) {
    await store.completeTask(taskId, { status: 'failed', error: body.error || 'task failed', body: {} })
    return { status: 'failed' }
  }
  for (const row of body.datasets || []) {
    await store.putPrivate({
      id: row.dataset_id, userId: task.userId, title: row.title || row.dataset_id,
      metadata: row.metadata, preview: row.preview,
      version: row.metadata?.provenance?.version || row.metadata?.version || 1,
      bytes: JSON.stringify(row.preview || {}).length, deletedAt: null, updatedAt: new Date()
    })
  }
  await store.completeTask(taskId, {
    status: 'completed', result: body.payload, error: null, body: {}
  })
  return { status: 'completed' }
}

export async function workerJob(jobId) {
  const job = await getStore().getJob(jobId)
  if (!job) throw httpError(404, 'job not found')
  return { job_id: job.id, status: job.status, cancel_requested: Boolean(job.cancelRequested) }
}
