import { httpError } from './errors.js'
import { MAX_SAVED_PER_USER } from './limits.js'
import { newId } from './serviceState.js'
import { getStore } from './store.js'
import { readResult } from './queueJobs.js'

export async function listSaved(userId) {
  return { saved: (await getStore().listSaved(userId)).map(publicSaved) }
}

export async function createSaved(userId, body) {
  const rows = await getStore().listSaved(userId)
  if (rows.length >= MAX_SAVED_PER_USER) throw httpError(429, 'saved research quota reached')
  const result = await readResult(userId, body.result_id)
  const configuration = await configurationFor(userId, body.result_id)
  const now = new Date()
  const row = await getStore().putSaved({
    id: newId('saved'), userId, title: body.title, notes: body.notes || '',
    resultId: body.result_id, configuration, createdAt: now, updatedAt: now
  })
  return { ...publicSaved(row), result }
}

export async function getSaved(userId, savedId) {
  const row = await owned(userId, savedId)
  return { ...publicSaved(row), result: await readResult(userId, row.resultId) }
}

export async function updateSaved(userId, savedId, body) {
  const row = await owned(userId, savedId)
  const next = await getStore().putSaved({
    ...row,
    title: body.title ?? row.title,
    notes: body.notes ?? row.notes,
    updatedAt: new Date()
  })
  return getSaved(userId, next.id)
}

export async function deleteSaved(userId, savedId) {
  const ok = await getStore().deleteSaved(userId, savedId)
  if (!ok) throw httpError(404, 'saved research not found')
  return { deleted: savedId }
}

export async function listExamples() {
  const rows = await getStore().listExamples()
  return {
    examples: rows.map((row) => ({
      id: row.id, title: row.title,
      supported: row.payload?.supported, unsupported: row.payload?.unsupported
    }))
  }
}

export async function getExample(exampleId) {
  const row = await getStore().getExample(exampleId)
  if (!row) throw httpError(404, 'example not found')
  return {
    id: row.id, title: row.title, result: row.payload.result,
    configuration: row.payload.configuration,
    supported: row.payload.supported, unsupported: row.payload.unsupported
  }
}

async function configurationFor(userId, resultId) {
  const example = await getStore().getExample(resultId)
  if (example) return example.payload.configuration
  const result = await getStore().getResult(resultId)
  if (!result || result.userId !== userId) throw httpError(404, 'result not found')
  const job = await getStore().getJob(result.jobId)
  if (!job) throw httpError(404, 'result not found')
  return job.configuration
}

async function owned(userId, savedId) {
  const row = await getStore().getSaved(userId, savedId)
  if (!row) throw httpError(404, 'saved research not found')
  return row
}

function publicSaved(row) {
  return {
    saved_id: row.id, title: row.title, notes: row.notes, result_id: row.resultId,
    configuration: row.configuration, created_at: iso(row.createdAt),
    updated_at: iso(row.updatedAt), contract: 'saved_research/v1'
  }
}

function iso(value) {
  return value instanceof Date ? value.toISOString() : value
}
