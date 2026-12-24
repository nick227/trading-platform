function clone(value) {
  return value == null ? value : structuredClone(value)
}

export function createMemoryStore() {
  const catalog = { payload: null }
  const examples = new Map()
  const datasets = new Map()
  const tasks = new Map()
  const jobs = new Map()
  const results = new Map()
  const saved = new Map()
  const worker = { lastSeenAt: null }

  return {
    async getCatalog() { return clone(catalog.payload) },
    async putCatalog(payload) { catalog.payload = clone(payload) },
    async listExamples() { return [...examples.values()].map(clone) },
    async getExample(id) { return clone(examples.get(id) || null) },
    async putExamples(rows) {
      examples.clear()
      for (const row of rows) examples.set(row.id, clone(row))
    },
    async listPrivate(userId) {
      return [...datasets.values()].filter((row) => row.userId === userId && !row.deletedAt).map(clone)
    },
    async getPrivate(userId, datasetId) {
      const row = datasets.get(datasetId)
      return row && row.userId === userId && !row.deletedAt ? clone(row) : null
    },
    async putPrivate(row) { datasets.set(row.id, clone(row)) },
    async deletePrivate(userId, datasetId) {
      const row = datasets.get(datasetId)
      if (!row || row.userId !== userId) return false
      datasets.delete(datasetId)
      return true
    },
    async createTask(row) { tasks.set(row.id, clone(row)); return clone(row) },
    async getTask(id) { return clone(tasks.get(id) || null) },
    async claimTask() {
      const row = [...tasks.values()].filter((item) => item.status === 'queued')
        .sort((a, b) => a.createdAt - b.createdAt)[0]
      if (!row) return null
      row.status = 'running'
      row.claimedAt = new Date()
      return clone(row)
    },
    async completeTask(id, patch) {
      const row = tasks.get(id)
      if (!row) return null
      Object.assign(row, patch)
      return clone(row)
    },
    async deleteTask(id) { return tasks.delete(id) },
    async purgeFinishedTasks(before) {
      for (const [id, row] of tasks) {
        if ((row.status === 'completed' || row.status === 'failed') && row.claimedAt && row.claimedAt < before) {
          tasks.delete(id)
        }
      }
    },
    async listJobs(userId) {
      return [...jobs.values()].filter((row) => row.userId === userId)
        .sort((a, b) => b.createdAt - a.createdAt).map(clone)
    },
    async getJob(id) { return clone(jobs.get(id) || null) },
    async insertJob(row) { jobs.set(row.id, clone(row)); return clone(row) },
    async updateJob(id, patch) {
      const row = jobs.get(id)
      if (!row) return null
      Object.assign(row, patch)
      return clone(row)
    },
    async findJob(userId, fingerprint, statuses) {
      return clone([...jobs.values()].find((row) =>
        row.userId === userId && row.fingerprint === fingerprint && statuses.includes(row.status)) || null)
    },
    async countJobs(userId, status) {
      return [...jobs.values()].filter((row) => row.userId === userId && row.status === status).length
    },
    async listJobsByStatus(status) {
      return [...jobs.values()].filter((row) => row.status === status)
        .sort((a, b) => a.createdAt - b.createdAt).map(clone)
    },
    async getResult(id) { return clone(results.get(id) || null) },
    async putResult(row) { results.set(row.id, clone(row)) },
    async deleteResult(userId, id) {
      const row = results.get(id)
      if (!row || row.userId !== userId) return false
      results.delete(id)
      return true
    },
    async listSaved(userId) {
      return [...saved.values()].filter((row) => row.userId === userId)
        .sort((a, b) => b.updatedAt - a.updatedAt).map(clone)
    },
    async getSaved(userId, id) {
      const row = saved.get(id)
      return row && row.userId === userId ? clone(row) : null
    },
    async putSaved(row) { saved.set(row.id, clone(row)); return clone(row) },
    async deleteSaved(userId, id) {
      const row = saved.get(id)
      if (!row || row.userId !== userId) return false
      saved.delete(id)
      return true
    },
    async heartbeat() { worker.lastSeenAt = new Date() },
    async workerSeenAt() { return worker.lastSeenAt }
  }
}
