/**
 * What a broadcast shares, and what that would mean on the viewer's own paper account.
 * Never returns the other person's cash, positions, or identity beyond the fill itself.
 */
import { capPaperOrder } from './simulationStance.js'
import { PARTICIPATION_LIMIT, broadcastStance, isRebroadcast, publicFill } from './broadcastParticipation.js'

export async function sharedPaperActivity(db, portfolioId) {
  if (!portfolioId || typeof db.execution?.findMany !== 'function') return []
  const rows = await db.execution.findMany({
    where: { portfolioId, status: 'filled' },
    orderBy: { filledAt: 'desc' },
    take: 40
  })
  return rows.filter(fill => !isRebroadcast(fill)).slice(0, 8).map(publicFill)
}

export async function receivedPaperActivity(db, userId, profileId) {
  if (!userId || !profileId || typeof db.execution?.findMany !== 'function') return []
  const rows = await db.execution.findMany({
    where: { userId, status: 'filled', sourceId: `paper-sync:${profileId}` },
    orderBy: { filledAt: 'desc' },
    take: 8
  })
  return rows.map(publicFill)
}

async function linkedPaper(db, userId) {
  if (typeof db.defaultPaperPortfolio?.findUnique !== 'function') return null
  const link = await db.defaultPaperPortfolio.findUnique({
    where: { userId },
    include: { portfolio: true }
  })
  return link?.portfolio ?? null
}

export async function participationPreview(db, userId, latest) {
  const base = {
    paperOnly: true,
    copiesShareCount: false,
    usesWholeAccount: false,
    forwardOnly: true,
    constraint: PARTICIPATION_LIMIT,
    estimate: null
  }
  if (!latest || !(Number(latest.price) > 0)) return base
  const paper = await linkedPaper(db, userId)
  const accountValue = Number(paper?.totalValue) > 0 ? Number(paper.totalValue) : Number(paper?.cashBalance)
  const sized = capPaperOrder({
    accountValue,
    notional: accountValue,
    confidence: 1,
    stance: broadcastStance()
  })
  if (!sized.allowed) return base
  return { ...base, estimate: { symbol: latest.symbol, side: latest.side, amount: sized.notional } }
}
