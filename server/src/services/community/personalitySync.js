/**
 * Sync joins the reader's paper account to a profile that is broadcasting.
 * The fleet replays that profile's future paper fills onto the reader's paper account.
 * It does not install a schedule, create a bot, or open either private account.
 */
import prisma from '../../loaders/prisma.js'
import { broadcastStance } from './broadcastParticipation.js'
import { CommunityConflictError, CommunityNotFoundError } from './errors.js'
import { canonicalProfileHandle, personalityStarter } from './personalityRoster.js'

export function createPersonalitySyncService({ db = prisma } = {}) {
  return {
    async sync(userId, handle) {
      const profile = await db.publicProfile.findUnique({ where: { handle: canonicalProfileHandle(handle) } })
      if (!profile || profile.status !== 'active' || profile.visibility !== 'public') {
        throw new CommunityNotFoundError('Profile not found')
      }
      if (profile.ownerUserId === userId) {
        throw new CommunityConflictError('You already operate this profile.')
      }
      if (!profile.broadcasting) {
        throw new CommunityConflictError('This profile is not broadcasting.')
      }
      if (!profile.featuredPortfolioId) {
        throw new CommunityConflictError('This profile has no paper activity to share.')
      }
      const stance = broadcastStance()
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
        futureOnly: true,
        syncedSince: saved.createdAt ?? null,
        paperOnly: true,
        followsSourceSimulation: true,
        copiesSourceQuantity: false,
        executesAutomatically: true
      }
    },

    async list(userId) {
      const rows = await db.personalitySync.findMany({
        where: { userId },
        include: { profile: { select: { id: true, handle: true, displayName: true, headline: true, broadcasting: true, broadcastingSince: true } } },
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
          broadcasting: Boolean(row.profile.broadcasting),
          broadcastingSince: row.profile.broadcastingSince ?? null,
          syncedSince: row.createdAt ?? null,
          futureOnly: true,
          simulationStatus: !row.profile.broadcasting ? 'not_broadcasting' : (latest ? 'simulated' : 'waiting_for_source'),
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
      const profile = await db.publicProfile.findUnique({ where: { handle: canonicalProfileHandle(handle) } })
      if (!profile) throw new CommunityNotFoundError('Profile not found')
      await db.personalitySync.deleteMany({ where: { userId, profileId: profile.id } })
      return { handle: profile.handle, synced: false, replicatesTrades: false, executesAutomatically: false }
    }
  }
}
