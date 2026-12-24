export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
export const MAX_RESULT_BYTES = 1_500_000
export const MAX_QUEUED_PER_USER = 3
export const MAX_RUNNING_PER_USER = 1
export const MAX_RUNNING_GLOBAL = 1
export const MAX_PRIVATE_DATASETS = 20
export const MAX_PRIVATE_BYTES = 50 * 1024 * 1024
export const MAX_SAVED_PER_USER = 50
export const WORKER_STALE_MS = 45_000
export const JOB_STALE_MS = 45_000
export const TASK_WAIT_MS = 20_000
export const UPLOAD_BODY_LIMIT = 14 * 1024 * 1024

export function researchMode() {
  return process.env.RESEARCH_MODE === 'queue' ? 'queue' : 'proxy'
}
