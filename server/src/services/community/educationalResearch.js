/** Owner-only read of a completed research report. Messages stay out of this view. */
import prisma from '../../loaders/prisma.js'
import { CommunityNotFoundError } from './errors.js'
import { projectPublishedResearch } from './profileDomain.js'

export async function readOwnerEducationalResearch(userId, sessionId, { prismaClient = prisma } = {}) {
  const session = await prismaClient.researchSession.findFirst({
    where: { id: sessionId, viewerUserId: null, status: 'completed' },
    include: { partner: { select: { userId: true, name: true } } }
  })
  if (!session || session.partner?.userId !== userId) {
    throw new CommunityNotFoundError('Completed research not found')
  }
  const report = session.report && typeof session.report === 'object' ? session.report : {}
  return {
    id: session.id,
    partnerName: session.partner.name,
    completedAt: session.completedAt,
    summary: typeof report.summary === 'string' ? report.summary : null,
    ...projectPublishedResearch(report),
    paperOnly: true
  }
}
