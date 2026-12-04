import { admitPaperMandateOrder } from '../../execution/simulation/admission.js'
/**
 * Each fleet pass submits future-eligible orders based on the source personality's
 * confirmed paper activity. Size follows the saved stance.
 * A published list is not read. A live portfolio is never written.
 */
import { createHash } from 'node:crypto'
import prisma from '../../loaders/prisma.js'
import { isExplicitInternalSimPortfolio } from '../../execution/providerRegistry.js'
import { ensureDefaultPaperPortfolio } from '../defaultPaperPortfolioService.js'
import { generateId, ID_PREFIXES } from '../../utils/idGenerator.js'
import { capPaperOrder, simulationStance } from './simulationStance.js'

function fillTime(fill) {
  if (fill.filledAt) return new Date(fill.filledAt).getTime()
  if (fill.simSession) return new Date(`${fill.simSession}T00:00:00Z`).getTime()
  return 0
}

function onSession(fill, session) {
  if (fill.simSession === session) return true
  const filled = fill.filledAt ? new Date(fill.filledAt).toISOString().slice(0, 10) : ''
  return filled === session
}

function heldShares(fills, ticker) {
  return fills.reduce((qty, fill) => {
    if (fill.ticker !== ticker || fill.status !== 'filled') return qty
    const signed = fill.direction === 'sell' ? -1 : 1
    return qty + Number(fill.filledQuantity ?? fill.quantity ?? 0) * signed
  }, 0)
}

async function readerPaper(db, userId) {
  if (typeof db.defaultPaperPortfolio?.findUnique === 'function') {
    const link = await db.defaultPaperPortfolio.findUnique({
      where: { userId },
      include: { portfolio: true }
    })
    if (link?.portfolio) return link.portfolio
  }
  return ensureDefaultPaperPortfolio(userId, { prismaClient: db })
}

export async function simulateSyncedPersonalities({ session, db = prisma, now = new Date() } = {}) {
  if (!session || typeof db.personalitySync?.findMany !== 'function') return []
  const syncs = await db.personalitySync.findMany({
    include: { profile: { select: { id: true, handle: true, featuredPortfolioId: true, broadcasting: true, broadcastingSince: true } } }
  })
  const results = []
  for (const sync of syncs) {
    const profile = sync.profile
    if (profile?.broadcasting === false) {
      results.push({ handle: profile.handle, status: 'not_broadcasting', session })
      continue
    }
    if (!profile?.featuredPortfolioId) {
      results.push({ handle: profile?.handle ?? null, status: 'no_source_simulation', session })
      continue
    }
    const paper = await readerPaper(db, sync.userId)
    if (!paper || paper.environment === 'alpaca_live' || !isExplicitInternalSimPortfolio(paper)) {
      results.push({ handle: profile.handle, status: 'paper_only', session })
      continue
    }
    const recorded = await db.execution.findMany({
      where: { portfolioId: profile.featuredPortfolioId, status: 'filled' }
    })
    const broadcastSince = profile.broadcasting === true
      ? (profile.broadcastingSince ? new Date(profile.broadcastingSince).getTime() : Number.POSITIVE_INFINITY)
      : 0
    const syncSince = sync.createdAt ? new Date(sync.createdAt).getTime() : 0
    const since = Math.max(broadcastSince, Number.isFinite(syncSince) ? syncSince : 0)
    const sourceFills = recorded
      .filter(fill => fill.userId !== sync.userId && onSession(fill, session) && fillTime(fill) >= since && !String(fill.sourceId ?? '').startsWith('paper-sync:'))
      .sort((a, b) => new Date(a.filledAt ?? 0) - new Date(b.filledAt ?? 0))
    if (!sourceFills.length) {
      results.push({ handle: profile.handle, status: 'waiting_for_source', session })
      continue
    }
    const accountValue = Number(paper.totalValue) > 0 ? Number(paper.totalValue) : Number(paper.cashBalance)
    const stance = simulationStance(sync.aggressiveness, sync.riskTolerance)
    const sized = capPaperOrder({ accountValue, notional: accountValue, confidence: 1, stance })
    const readerFills = await db.execution.findMany({ where: { userId: sync.userId, portfolioId: paper.id, status: 'filled' } })
    let wrote = 0
    const refusals = []
    for (const source of sourceFills) {
      const clientOrderId = `psync_${createHash('sha256').update([sync.id, session, source.id, source.ticker, source.direction].join('|')).digest('hex').slice(0, 40)}`
      const prior = await db.execution.findFirst({ where: { clientOrderId } })
      if (prior) {
        wrote += 1
        continue
      }
      const price = Number(source.filledPrice)
      const budgetQty = price > 0 && sized.allowed ? Math.floor((sized.notional / price) * 10000) / 10000 : 0
      const quantity = source.direction === 'sell' ? Math.min(budgetQty, heldShares(readerFills, source.ticker)) : budgetQty
      if (!(quantity > 0)) continue
      const id = generateId(ID_PREFIXES.EXECUTION)
      try {
        const created = await admitPaperMandateOrder(db, {
          data: {
            id,
            userId: sync.userId,
            portfolioId: paper.id,
            ticker: source.ticker,
            direction: source.direction,
            quantity,
            price,
            commission: 0,
            fees: 0,
            pnl: 0,
            status: 'queued',
            origin: 'bot',
            sourceType: 'UNKNOWN',
            sourceId: `paper-sync:${profile.id}`,
            clientOrderId,
            simSession: session
          }
        })
        readerFills.push(created)
        wrote += 1
      } catch (error) {
        if (error.code !== 'ORDER_REFUSED') throw error
        refusals.push({ symbol: source.ticker, reason: error.message })
      }
    }
    results.push({
      handle: profile.handle,
      status: wrote > 0 ? 'queued' : refusals.length ? 'order_refused' : 'below_one_share',
      session,
      activity: wrote,
      refusals
    })
  }
  return results
}
