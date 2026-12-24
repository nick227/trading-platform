import { JOB_STALE_MS, WORKER_STALE_MS } from './limits.js'
import { getStore } from './store.js'

export async function serviceState() {
  const seen = await getStore().workerSeenAt()
  const online = Boolean(seen && Date.now() - new Date(seen).getTime() <= WORKER_STALE_MS)
  return {
    mode: 'queue',
    worker: online ? 'online' : 'offline',
    message: online
      ? 'Research worker is online.'
      : 'Research jobs stay queued until the local research worker is online. Completed results and starter examples remain available.'
  }
}

export async function recoverJobs() {
  const store = getStore()
  await store.purgeFinishedTasks(new Date(Date.now() - 60_000))
  const running = await store.listJobsByStatus('running')
  const cutoff = Date.now() - JOB_STALE_MS
  for (const job of running) {
    const beat = job.heartbeatAt ? new Date(job.heartbeatAt).getTime() : 0
    if (beat >= cutoff) continue
    if (job.cancelRequested) {
      await store.updateJob(job.id, {
        status: 'cancelled', finishedAt: new Date(), progress: { phase: 'cancelled' }
      })
    } else {
      await store.updateJob(job.id, {
        status: 'queued', startedAt: null, heartbeatAt: null, claimedBy: null,
        progress: { phase: 'queued', recovered: true }
      })
    }
  }
}

export function newId(prefix) {
  return `${prefix}_${Math.random().toString(16).slice(2, 14)}`
}
