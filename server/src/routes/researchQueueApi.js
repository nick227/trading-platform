import { UPLOAD_BODY_LIMIT } from '../research/limits.js'
import {
  deletePrivate, inspectDataset, listDatasets, previewDataset, renamePrivate, runUploadTask
} from '../research/queueDatasets.js'
import {
  cancelJob, deleteResult, getJob, listJobs, readResult, submitJob
} from '../research/queueJobs.js'
import {
  createSaved, deleteSaved, getExample, getSaved, listExamples, listSaved, updateSaved
} from '../research/queueSaved.js'
import { serviceState } from '../research/serviceState.js'

function userId(request) {
  return request.user.id
}

async function send(reply, error) {
  return reply.code(error.statusCode || 500).send(error.body || { error: error.message })
}

function wrap(handler) {
  return async (request, reply) => {
    try {
      return await handler(request, reply)
    } catch (error) {
      return send(reply, error)
    }
  }
}

export default async function researchQueueApi(fastify) {
  const upload = { bodyLimit: UPLOAD_BODY_LIMIT }
  fastify.get('/status', wrap(async () => serviceState()))
  fastify.get('/datasets', wrap((request) => listDatasets(userId(request), request.query)))
  fastify.post('/datasets/preview', { ...upload }, wrap((request) =>
    runUploadTask(userId(request), 'preview', request.body)))
  fastify.post('/datasets', { ...upload }, wrap((request) =>
    runUploadTask(userId(request), 'import', request.body)))
  fastify.get('/datasets/:datasetId/preview', wrap((request) =>
    previewDataset(userId(request), request.params.datasetId)))
  fastify.get('/datasets/:datasetId', wrap((request) =>
    inspectDataset(userId(request), request.params.datasetId)))
  fastify.patch('/datasets/:datasetId', wrap((request) =>
    renamePrivate(userId(request), request.params.datasetId, request.body.title)))
  fastify.put('/datasets/:datasetId', { ...upload }, wrap((request) =>
    runUploadTask(userId(request), 'replace', request.body, request.params.datasetId)))
  fastify.delete('/datasets/:datasetId', wrap((request) =>
    deletePrivate(userId(request), request.params.datasetId)))
  fastify.post('/jobs', wrap((request) => submitJob(userId(request), request.body)))
  fastify.get('/jobs', wrap((request) => listJobs(userId(request))))
  fastify.get('/jobs/:jobId', wrap((request) => getJob(userId(request), request.params.jobId)))
  fastify.post('/jobs/:jobId/cancel', wrap((request) =>
    cancelJob(userId(request), request.params.jobId)))
  fastify.get('/results/:resultId', wrap((request) =>
    readResult(userId(request), request.params.resultId)))
  fastify.delete('/results/:resultId', wrap((request) =>
    deleteResult(userId(request), request.params.resultId)))
  fastify.get('/saved', wrap((request) => listSaved(userId(request))))
  fastify.post('/saved', wrap((request) => createSaved(userId(request), request.body)))
  fastify.get('/saved/:savedId', wrap((request) => getSaved(userId(request), request.params.savedId)))
  fastify.patch('/saved/:savedId', wrap((request) =>
    updateSaved(userId(request), request.params.savedId, request.body)))
  fastify.delete('/saved/:savedId', wrap((request) =>
    deleteSaved(userId(request), request.params.savedId)))
  fastify.get('/examples', wrap(() => listExamples()))
  fastify.get('/examples/:exampleId', wrap((request) => getExample(request.params.exampleId)))
}
