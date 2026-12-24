import prisma from '../loaders/prisma.js'

export function createPrismaStore(db = prisma) {
  return {
    async getCatalog() {
      const row = await db.researchCatalog.findUnique({ where: { id: 'catalog' } })
      return row?.payload || null
    },
    async putCatalog(payload) {
      await db.researchCatalog.upsert({
        where: { id: 'catalog' },
        create: { id: 'catalog', payload, publishedAt: new Date() },
        update: { payload, publishedAt: new Date() }
      })
    },
    async listExamples() {
      return db.researchExample.findMany({ orderBy: { id: 'asc' } })
    },
    async getExample(id) {
      return db.researchExample.findUnique({ where: { id } })
    },
    async putExamples(rows) {
      await db.researchExample.deleteMany()
      if (rows.length) await db.researchExample.createMany({ data: rows })
    },
    async listPrivate(userId) {
      return db.researchDataset.findMany({ where: { userId, deletedAt: null } })
    },
    async getPrivate(userId, datasetId) {
      const row = await db.researchDataset.findUnique({ where: { id: datasetId } })
      return row && row.userId === userId && !row.deletedAt ? row : null
    },
    async putPrivate(row) {
      const { id, ...rest } = row
      await db.researchDataset.upsert({
        where: { id },
        create: row,
        update: rest
      })
    },
    async deletePrivate(userId, datasetId) {
      const row = await db.researchDataset.findUnique({ where: { id: datasetId } })
      if (!row || row.userId !== userId) return false
      await db.researchDataset.delete({ where: { id: datasetId } })
      return true
    },
    async createTask(row) {
      return db.researchTask.create({ data: row })
    },
    async getTask(id) {
      return db.researchTask.findUnique({ where: { id } })
    },
    async claimTask() {
      const row = await db.researchTask.findFirst({
        where: { status: 'queued' }, orderBy: { createdAt: 'asc' }
      })
      if (!row) return null
      const updated = await db.researchTask.updateMany({
        where: { id: row.id, status: 'queued' },
        data: { status: 'running', claimedAt: new Date() }
      })
      return updated.count ? db.researchTask.findUnique({ where: { id: row.id } }) : null
    },
    async completeTask(id, patch) {
      return db.researchTask.update({ where: { id }, data: patch })
    },
    async deleteTask(id) {
      await db.researchTask.delete({ where: { id } }).catch(() => null)
      return true
    },
    async purgeFinishedTasks(before) {
      await db.researchTask.deleteMany({
        where: { status: { in: ['completed', 'failed'] }, claimedAt: { lt: before } }
      })
    },
    async listJobs(userId) {
      return db.researchJob.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } })
    },
    async getJob(id) {
      return db.researchJob.findUnique({ where: { id } })
    },
    async insertJob(row) {
      return db.researchJob.create({ data: row })
    },
    async updateJob(id, patch) {
      return db.researchJob.update({ where: { id }, data: patch })
    },
    async findJob(userId, fingerprint, statuses) {
      return db.researchJob.findFirst({
        where: { userId, fingerprint, status: { in: statuses } },
        orderBy: { createdAt: 'desc' }
      })
    },
    async countJobs(userId, status) {
      return db.researchJob.count({ where: { userId, status } })
    },
    async listJobsByStatus(status) {
      return db.researchJob.findMany({ where: { status }, orderBy: { createdAt: 'asc' } })
    },
    async getResult(id) {
      return db.researchResult.findUnique({ where: { id } })
    },
    async putResult(row) {
      const { id, ...rest } = row
      await db.researchResult.upsert({ where: { id }, create: row, update: rest })
    },
    async deleteResult(userId, id) {
      const row = await db.researchResult.findUnique({ where: { id } })
      if (!row || row.userId !== userId) return false
      await db.researchResult.delete({ where: { id } })
      return true
    },
    async listSaved(userId) {
      return db.researchSaved.findMany({ where: { userId }, orderBy: { updatedAt: 'desc' } })
    },
    async getSaved(userId, id) {
      const row = await db.researchSaved.findUnique({ where: { id } })
      return row && row.userId === userId ? row : null
    },
    async putSaved(row) {
      const { id, ...rest } = row
      return db.researchSaved.upsert({ where: { id }, create: row, update: rest })
    },
    async deleteSaved(userId, id) {
      const row = await db.researchSaved.findUnique({ where: { id } })
      if (!row || row.userId !== userId) return false
      await db.researchSaved.delete({ where: { id } })
      return true
    },
    async heartbeat() {
      await db.researchWorkerState.upsert({
        where: { id: 'worker' },
        create: { id: 'worker', lastSeenAt: new Date() },
        update: { lastSeenAt: new Date() }
      })
    },
    async workerSeenAt() {
      const row = await db.researchWorkerState.findUnique({ where: { id: 'worker' } })
      return row?.lastSeenAt || null
    }
  }
}
