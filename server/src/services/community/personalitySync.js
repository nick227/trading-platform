/**
 * Sync stores the reader's own paper settings for a starter personality.
 * It does not install the source schedule, create a bot, or copy trades.
 */
import prisma from '../../loaders/prisma.js'
import { CommunityConflictError, CommunityNotFoundError } from './errors.js'
import { personalityStarter } from './personalityRoster.js'
import { capPaperOrder, simulationStance } from './simulationStance.js'

export function universeTicker(universe) {
  const symbol = String(universe || '').trim().toUpperCase()
  return /^[A-Z][A-Z0-9.]{0,9}$/.test(symbol) ? symbol : null
}

export async function paperSyncCeiling(db, userId, symbol, accountValue) {
  if (typeof db?.personalitySync?.findMany !== 'function') return null
  const rows = await db.personalitySync.findMany({
    where: { userId },
    include: { profile: { select: { handle: true } } }
  })
  let ceiling = null
  for (const row of rows) {
    const starter = personalityStarter(row.profile?.handle)
    if (universeTicker(starter?.universe) !== symbol) continue
    const stance = simulationStance(row.aggressiveness, row.riskTolerance)
    const capped = capPaperOrder({ accountValue, notional: accountValue, confidence: 1, stance })
    const next = capped.allowed ? capped.notional : 0
    ceiling = ceiling == null ? next : Math.min(ceiling, next)
  }
  return ceiling
}

async function accountValueFor(db, userId) {
  if (typeof db.defaultPaperPortfolio?.findUnique !== 'function') return null
  const row = await db.defaultPaperPortfolio.findUnique({
    where: { userId },
    include: { portfolio: { select: { totalValue: true, cashBalance: true } } }
  })
  const total = Number(row?.portfolio?.totalValue)
  const cash = Number(row?.portfolio?.cashBalance)
  if (total > 0) return total
  return cash > 0 ? cash : null
}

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
        replicatesTrades: false,
        executesAutomatically: false
      }
    },

    async list(userId) {
      const rows = await db.personalitySync.findMany({
        where: { userId },
        include: { profile: { select: { handle: true, displayName: true, headline: true } } },
        orderBy: { createdAt: 'desc' }
      })
      const accountValue = await accountValueFor(db, userId)
      return rows.map(row => {
        const starter = personalityStarter(row.profile.handle)
        const stance = simulationStance(row.aggressiveness, row.riskTolerance)
        const capped = accountValue == null ? null : capPaperOrder({ accountValue, notional: accountValue, confidence: 1, stance })
        return {
          handle: row.profile.handle,
          displayName: starter?.name || row.profile.displayName,
          headline: starter?.personality || row.profile.headline,
          aggressiveness: row.aggressiveness,
          riskTolerance: row.riskTolerance,
          symbol: universeTicker(starter?.universe),
          paperBudget: capped?.allowed ? capped.notional : null,
          maxRiskPerTrade: stance.maxRiskPerTrade,
          minConfidence: stance.minConfidence,
          replicatesTrades: false,
          executesAutomatically: false,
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
