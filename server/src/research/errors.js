export function httpError(statusCode, message, extra = {}) {
  const err = new Error(message)
  err.statusCode = statusCode
  Object.assign(err, extra)
  return err
}

export function publicJob(job, service) {
  return {
    job_id: job.id,
    operation: job.operation,
    status: job.status,
    progress: job.progress,
    result_id: job.resultId,
    error: job.error,
    created_at: iso(job.createdAt),
    started_at: iso(job.startedAt),
    finished_at: iso(job.finishedAt),
    methodology: 'correlation/v2',
    contract: 'research_job/v1',
    cancel_requested: Boolean(job.cancelRequested),
    service
  }
}

function iso(value) {
  if (!value) return null
  return value instanceof Date ? value.toISOString() : value
}
