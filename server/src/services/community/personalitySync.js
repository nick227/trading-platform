/**
 * Sync stores the reader's stance for a starter personality.
 * The fleet replays that personality's paper fills onto the reader's paper account.
 * It does not install a schedule or create a bot.
 */
import prisma from '../../loaders/prisma.js'
import { CommunityConflictError, CommunityNotFoundError } from './errors.js'
import { personalityStarter } from './personalityRoster.js'
import { simulationStance } from './simulationStance.js'

export function createPersonalitySyncService({ db = prisma } = {}) {
  return {
    async sync(userId, handle, input = {}) {
      const profile = await db.publicProfile.findUnique({ where: { handle: String(handle || '').trim() } })
      if (!profile || profile.status !== 'active' || profile.visibility !== 'public') {
        throw new CommunityNotFoundError('Profile not found')
      }
      const starter = personalityStarter(profile.handle)
      if (!starter) throw new CommunityNotFoundError('This profile has no starter settings.')
      if (profile.ownerUserId === userId) {
        throw new CommunityConflictError('A profile owner already runs this personality.')
      }
      const stance = simulationStance(
        input.aggressiveness ?? starter.aggressiveness,
        input.riskTolerance ?? starter.riskTolerance
      )
      const saved = await db.personalitySync.upsert({
        where: { userId_profileId: { userId, profileId: profile.id } },
        create: {
          userId,
          profileId: profile.id,
          aggressiveness: stance.aggressiveness,
          riskTolerance: stance.riskTolerance,
          maxRiskPerTrade: stance.maxRiskPerTrade,
          minConfidence: stance.minConfidence
        },
        update: {
          aggressiveness: stance.aggressiveness,
          riskTolerance: stance.riskTolerance,
          maxRiskPerTrade: stance.maxRiskPerTrade,
          minConfidence: stance.minConfidence
        }
      })
      return {
        id: saved.id,
        handle: profile.handle,
        synced: true,
        aggressiveness: saved.aggressiveness,
        riskTolerance: saved.riskTolerance,
        maxRiskPerTrade: saved.maxRiskPerTrade,
        minConfidence: saved.minConfidence,
        paperOnly: true,
        followsSourceSimulation: true,
        copiesSourceQuantity: false,
        executesAutomatically: true
      }
    },

    async list(userId) {
      const rows = await db.personalitySync.findMany({
        where: { userId },
        include: { profile: { select: { id: true, handle: true, displayName: true, headline: true } } },
        orderBy: { createdAt: 'desc' }
      })
      const activity = typeof db.execution?.findMany === 'function'
        ? await db.execution.findMany({
          where: { userId, status: 'filled', sourceId: { startsWith: 'paper-sync:' } },
          orderBy: { filledAt: 'desc' }
        })
        : []
      return rows.map(row => {
        const starter = personalityStarter(row.profile.handle)
        const latest = activity.find(fill => fill.sourceId === `paper-sync:${row.profile.id}`)
        return {
          handle: row.profile.handle,
          displayName: starter?.name || row.profile.displayName,
          headline: starter?.personality || row.profile.headline,
          aggressiveness: row.aggressiveness,
          riskTolerance: row.riskTolerance,
          simulationStatus: latest ? 'simulated' : 'waiting_for_source',
          lastSession: latest?.simSession ?? null,
          lastActivityAt: latest?.filledAt ?? null,
          paperOnly: true,
          followsSourceSimulation: true,
          copiesSourceQuantity: false,
          executesAutomatically: true,
          followsPublishedList: false
        }
      })
    },

    async unsync(userId, handle) {
      const profile = await db.publicProfile.findUnique({ where: { handle: String(handle || '').trim() } })
      if (!profile) throw new CommunityNotFoundError('Profile not found')
      await db.personalitySync.deleteMany({ where: { userId, profileId: profile.id } })
      return { handle: profile.handle, synced: false, replicatesTrades: false, executesAutomatically: false }
    }
  }
}
