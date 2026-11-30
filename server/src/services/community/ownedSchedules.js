/** The reader's imported educational schedules, including paused copies. */
import prisma from '../../loaders/prisma.js'

export async function listOwnedSchedules(userId, { prismaClient = prisma } = {}) {
  const rows = await prismaClient.programInstallation.findMany({
    where: { userId, status: { in: ['active', 'paused'] } },
    orderBy: { updatedAt: 'desc' },
    take: 50,
    include: { package: { select: { title: true } } }
  })
  return {
    installations: rows.map(row => ({
      id: row.id,
      title: row.package?.title ?? 'Imported schedule',
      status: row.status,
      revision: row.revision,
      customized: Boolean(row.isCustomized)
    }))
  }
}
