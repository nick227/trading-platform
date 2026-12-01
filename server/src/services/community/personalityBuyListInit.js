/**
 * Turns a personality's proposed Buy List into paper holdings.
 * A proposal does not require existing positions. A recorded snapshot does.
 * Orders go through the internal simulator and are skipped when already filled.
 */
import { randomUUID } from 'node:crypto'
import prisma from '../../loaders/prisma.js'
import { engineClient } from '../../clients/engine.js'
import { settleScheduledSimulatedExecution } from '../../execution/executionGateway.js'
import { computeAiBotForwardEquity } from '../ai/aiBotService.js'
import { createBuyListService } from './buyListService.js'
import { capPaperOrder, simulationStance } from './simulationStance.js'

export const PAPER_ORDER_NOTIONAL_CAP = 2000

export const PERSONALITY_PROPOSALS = Object.freeze([
  { handle: 'trend-hold', name: "Evelyn's Buy List", description: 'Proposed SPY position. Remaining capital stays in cash.', lines: [{ symbol: 'SPY', amount: '4000' }] },
  { handle: 'buy-with-a-stop', name: "Marcus's Buy List", description: 'Proposed SPY position. Remaining capital stays in cash.', lines: [{ symbol: 'SPY', amount: '4000' }] },
  { handle: 'momentum-ai', name: "Julian's Buy List", description: 'Proposed SPY position. This is a proposal, not a record of past holdings.', lines: [{ symbol: 'SPY', amount: '4000' }] },
  { handle: 'price-trigger', name: "Claire's Buy List", description: 'Proposed SPY position. Remaining capital stays in cash.', lines: [{ symbol: 'SPY', amount: '4000' }] },
  { handle: 'rise-and-exit', name: "Adrian's Buy List", description: 'Proposed SPY position. Remaining capital stays in cash.', lines: [{ symbol: 'SPY', amount: '4000' }] },
  { handle: 'stock-trader-ai', name: "Maya's Buy List", description: 'Proposed QQQ position. This is a proposal, not a record of past holdings.', lines: [{ symbol: 'QQQ', amount: '4000' }] },
  { handle: 'alpha-research-follower', name: "Victor's Buy List", description: 'Proposed broad-market funds. Remaining capital stays in cash.', lines: [{ symbol: 'SPY', amount: '2000' }, { symbol: 'QQQ', amount: '1000' }] },
  { handle: 'scheduled-buy', name: "Eleanor's Buy List", description: 'Proposed large-cap positions. Remaining capital stays in cash.', lines: [{ symbol: 'AAPL', amount: '1000' }, { symbol: 'MSFT', amount: '1000' }, { symbol: 'JPM', amount: '1000' }] }
])

export const GRAB_BAGS = Object.freeze([
  { name: 'Technology', description: 'Technology sector collection.', lines: [{ symbol: 'QQQ', amount: '2000' }, { symbol: 'NVDA', amount: '1500' }, { symbol: 'AAPL', amount: '1500' }] },
  { name: 'Broad Market', description: 'Broad-market funds.', lines: [{ symbol: 'SPY', amount: '5000' }] },
  { name: 'Energy', description: 'Energy sector collection.', lines: [{ symbol: 'XOM', amount: '2000' }] },
  { name: 'Large Cap', description: 'Established large-cap companies.', lines: [{ symbol: 'AAPL', amount: '1500' }, { symbol: 'MSFT', amount: '1500' }, { symbol: 'JPM', amount: '1500' }] },
  { name: 'Healthcare', description: 'Healthcare companies.', lines: [{ symbol: 'JNJ', amount: '2000' }] },
  { name: 'Sector Comparison', description: 'A collection spanning different industries.', lines: [{ symbol: 'NVDA', amount: '1000' }, { symbol: 'JPM', amount: '1000' }, { symbol: 'XOM', amount: '1000' }] }
])

export async function reconcileUnbackedPaperBalance(portfolio, allocatedAmount, db) {
  const where = { portfolioId: portfolio.id }
  const [fills, entries, lots] = await Promise.all([
    db.execution.count({ where: { ...where, filledQuantity: { gt: 0 } } }),
    db.portfolioCashEntry.count({ where }),
    db.positionLot.count({ where })
  ])
  if (fills || entries || lots) return { changed: false, reason: 'ledger_present' }
  const target = Number(allocatedAmount)
  if (Number(portfolio.cashBalance) === target && Number(portfolio.totalValue) === target) {
    return { changed: false, reason: 'already_aligned', cash: target, total: target }
  }
  await db.portfolio.update({ where: { id: portfolio.id }, data: { cashBalance: target, totalValue: target } })
  return {
    changed: true,
    reason: 'unbacked_cache_reset',
    cash: target,
    total: target,
    previousCash: String(portfolio.cashBalance),
    previousTotal: String(portfolio.totalValue)
  }
}

async function latestSession(engine) {
  const bars = await engine.getDailyBars('SPY', '2026-11-01', '2026-11-30')
  const session = bars?.bars?.at(-1)?.[0]
  if (!session) throw new Error('No completed session price is available')
  return session
}

async function ensureProposal(db, service, ownerUserId, profile, proposal) {
  const existing = await db.buyList.findFirst({
    where: { ownerUserId, profileId: profile.id, publisherKind: 'personality', status: { not: 'archived' } },
    orderBy: { createdAt: 'asc' }
  })
  if (!existing) {
    const created = await service.create(ownerUserId, { ...proposal, publisherKind: 'personality', profileId: profile.id, sourceKind: 'proposal' }, { actorIsPlatform: true })
    return service.publish(ownerUserId, created.id, { expectedRevision: created.revision })
  }
  if (existing.status === 'published') return service.getOwned(ownerUserId, existing.id)
  return service.publish(ownerUserId, existing.id, { expectedRevision: existing.revision })
}

async function heldShares(db, portfolioId, symbol) {
  const fills = await db.execution.findMany({ where: { portfolioId, ticker: symbol, status: 'filled' } })
  return fills.reduce((qty, fill) => qty + Number(fill.filledQuantity ?? 0) * (fill.direction === 'sell' ? -1 : 1), 0)
}

async function syncStance(db, userId, profileId) {
  if (!profileId || typeof db.personalitySync?.findUnique !== 'function') return null
  const row = await db.personalitySync.findUnique({ where: { userId_profileId: { userId, profileId } } })
  return row ? simulationStance(row.aggressiveness, row.riskTolerance) : null
}

async function buyProposed(bot, portfolio, list, session, { db, engine }) {
  const placed = []
  let cash = Number(portfolio.cashBalance)
  const stance = await syncStance(db, bot.userId, list.profileId)
  const accountValue = Number(portfolio.totalValue) || cash
  for (const line of list.publication.lines) {
    const side = line.side === 'sell' ? 'sell' : 'buy'
    const clientOrderId = (side === 'sell'
      ? `co_bl_${list.publication.id}_sell_${line.symbol}`
      : `co_bl_${list.publication.id}_${line.symbol}`).slice(0, 64)
    const prior = await db.execution.findFirst({ where: { clientOrderId } })
    if (prior?.status === 'filled') {
      placed.push({ symbol: line.symbol, status: 'already_filled' })
      continue
    }
    const quote = await engine.getSessionClose(line.symbol, session)
    const price = Number(quote?.close)
    let proposed = Math.min(Number(line.amount), PAPER_ORDER_NOTIONAL_CAP, side === 'buy' ? cash : Number(line.amount))
    if (stance) {
      const capped = capPaperOrder({ accountValue, notional: proposed, confidence: 1, stance })
      if (!capped.allowed) {
        placed.push({ symbol: line.symbol, side, status: 'left_in_cash', reason: capped.reason })
        continue
      }
      proposed = capped.notional
    }
    const wanted = price > 0 ? Math.floor(proposed / price) : 0
    const held = side === 'sell' ? await heldShares(db, portfolio.id, line.symbol) : wanted
    const quantity = side === 'sell' ? Math.min(wanted, Math.floor(held)) : wanted
    if (quantity < 1) {
      placed.push({ symbol: line.symbol, side, status: side === 'sell' ? 'unsold' : 'left_in_cash', reason: side === 'sell' && held < 1 ? 'no_holding' : 'below_one_share' })
      continue
    }
    const execution = prior ?? await db.execution.create({
      data: {
        id: `exec_bl_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
        userId: bot.userId,
        portfolioId: portfolio.id,
        botId: bot.id,
        ticker: line.symbol,
        direction: side,
        quantity,
        price,
        origin: 'bot',
        sourceType: 'BUY_LIST',
        sourceId: list.publication.id,
        status: 'queued',
        simSession: session,
        clientOrderId,
        commission: 0,
        fees: 0,
        pnl: 0
      }
    })
    const audit = await db.executionAudit.findFirst({ where: { executionId: execution.id, eventType: 'execution_created' } })
    if (!audit) {
      await db.executionAudit.create({
        data: {
          id: `aud_bl_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
          executionId: execution.id,
          userId: bot.userId,
          workerId: 'buy_list_init',
          eventType: 'execution_created',
          detail: `Queued Buy List buy for ${line.symbol}`,
          metadata: { executionModel: 'daily_close', buyListVersionId: list.publication.id }
        }
      })
    }
    const settled = await settleScheduledSimulatedExecution(execution, { currentSession: session, prismaClient: db, engine })
    if (settled.status === 'filled' && side === 'buy') cash -= quantity * Number(settled.filledExecution.fillPrice)
    placed.push({ symbol: line.symbol, status: settled.status, quantity })
  }
  return placed
}

export async function initializePersonalityBuyLists({
  db = prisma,
  engine = engineClient,
  handles = PERSONALITY_PROPOSALS.map(row => row.handle)
} = {}) {
  const service = createBuyListService({ db })
  const session = await latestSession(engine)
  const results = []
  for (const proposal of PERSONALITY_PROPOSALS.filter(row => handles.includes(row.handle))) {
    const profile = await db.publicProfile.findUnique({ where: { handle: proposal.handle } })
    if (!profile?.featuredPortfolioId) {
      results.push({ handle: proposal.handle, status: 'skipped', reason: 'profile_missing' })
      continue
    }
    const portfolio = await db.portfolio.findUnique({ where: { id: profile.featuredPortfolioId } })
    const bot = await db.bot.findFirst({ where: { portfolioId: portfolio.id, userId: profile.ownerUserId, deletedAt: null } })
    if (!bot) {
      results.push({ handle: proposal.handle, status: 'skipped', reason: 'bot_missing' })
      continue
    }
    const allocated = Number(bot.config?.allocatedAmount) || 10000
    const reconciliation = await reconcileUnbackedPaperBalance(portfolio, allocated, db)
    const fresh = reconciliation.changed
      ? await db.portfolio.findUnique({ where: { id: portfolio.id } })
      : portfolio
    const list = await ensureProposal(db, service, profile.ownerUserId, profile, proposal)
    const orders = await buyProposed(bot, fresh, list, session, { db, engine })
    await computeAiBotForwardEquity(bot.id, { asOfSession: session, prismaClient: db, engine })
    results.push({ handle: proposal.handle, status: 'ready', listId: list.id, reconciliation, orders })
  }
  return { session, results }
}

export async function publishGrabBags(actorUserId, { db = prisma } = {}) {
  const service = createBuyListService({ db })
  const results = []
  for (const bag of GRAB_BAGS) {
    const existing = await db.buyList.findFirst({
      where: { ownerUserId: actorUserId, publisherKind: 'site', name: bag.name, status: { not: 'archived' } }
    })
    if (existing?.status === 'published') {
      results.push({ name: bag.name, id: existing.id, status: 'already_published' })
      continue
    }
    const row = existing ?? await service.create(actorUserId, { ...bag, publisherKind: 'site', sourceKind: 'proposal' }, { actorIsPlatform: true })
    const published = await service.publish(actorUserId, row.id, { expectedRevision: row.revision })
    results.push({ name: bag.name, id: published.id, status: 'published' })
  }
  return results
}
