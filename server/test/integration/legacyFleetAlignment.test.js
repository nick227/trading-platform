import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { ensurePlatformFleet, fleetBookCash, OPENING_CAPITAL_ALIGNMENT_ID, PLATFORM_OPENING_CAPITAL, platformFleetIds } from '../../src/services/platformFleetService.js'
import { internalBookCash } from '../../src/services/internalPortfolioCash.js'

const seed = JSON.parse(readFileSync(new URL('../../prisma/seeds/bot-templates.json', import.meta.url), 'utf8'))
const templates = Array.isArray(seed) ? seed : seed.templates

// Production shape before 2026-12-06: members created Nov 29 with $10k, SPY only and a $2,000 cap.
async function legacyFleet() {
  const db = createMemoryPrisma()
  for (const t of templates) await db.botTemplate.create({ data: t })
  await ensurePlatformFleet({ prismaClient: db, includeAiPersonalities: false })
  for (const id of ['tmpl_spy_trend_filter', 'tmpl_loss_guard']) {
    const ids = platformFleetIds(id)
    await db.portfolio.update({ where: { id: ids.portfolioId }, data: { cashBalance: 10000, totalValue: 10000 } })
    const bot = await db.bot.findUnique({ where: { id: ids.botId } })
    await db.bot.update({ where: { id: ids.botId }, data: { config: { ...bot.config, tickers: ['SPY'], allocatedAmount: 10000, maxOrderNotional: 2000 } } })
  }
  return db
}

describe('legacy fleet members are aligned with platform provisioning', () => {
  it('tops up a never-traded member by an appended deposit, leaving its opening record as it was', async () => {
    const db = await legacyFleet()
    const ids = platformFleetIds('tmpl_spy_trend_filter')
    const res = await ensurePlatformFleet({ prismaClient: db, includeAiPersonalities: false })
    expect(res.find((r) => r.templateId === 'tmpl_spy_trend_filter').aligned).toMatchObject({ topUp: 90000, tickers: ['SPY', 'QQQ', 'MSFT', 'JPM'], maxOrderNotional: 2000 })

    const portfolio = await db.portfolio.findUnique({ where: { id: ids.portfolioId } })
    expect(portfolio.cashBalance).toBe(10000) // the opening record is not rewritten
    const [entry] = await db.portfolioCashEntry.findMany({ where: { portfolioId: ids.portfolioId } })
    expect(entry).toMatchObject({ entryType: 'external_deposit', externalActivityId: OPENING_CAPITAL_ALIGNMENT_ID(ids.portfolioId) })
    expect(await internalBookCash(portfolio, db)).toBe(PLATFORM_OPENING_CAPITAL)
    expect(await fleetBookCash(portfolio, null, db)).toBe(PLATFORM_OPENING_CAPITAL)

    const bot = await db.bot.findUnique({ where: { id: ids.botId } })
    expect(bot.config).toMatchObject({ allocatedAmount: PLATFORM_OPENING_CAPITAL, maxOrderNotional: 2000, tickers: ['SPY', 'QQQ', 'MSFT', 'JPM'] })
    const [audit] = await db.adminAuditLog.findMany({ where: { targetId: ids.botId } })
    expect(audit).toMatchObject({ adminId: 'system', action: 'platform_fleet_opening_capital_aligned', targetType: 'bot' })
    expect(audit.payload.before).toEqual({ tickers: ['SPY'], allocatedAmount: 10000, maxOrderNotional: 2000 })
    // Bot event types are a closed database enum; the alignment adds none.
    expect((await db.botEvent.findMany({ where: { botId: ids.botId } })).map((e) => e.type)).toEqual(['bot_resumed'])

    // Idempotent: a second start deposits nothing more and logs nothing more.
    const again = await ensurePlatformFleet({ prismaClient: db, includeAiPersonalities: false })
    expect(again.find((r) => r.templateId === 'tmpl_spy_trend_filter').aligned).toBeUndefined()
    expect(await db.portfolioCashEntry.findMany({ where: { portfolioId: ids.portfolioId } })).toHaveLength(1)
    expect(await db.adminAuditLog.findMany({ where: { targetId: ids.botId } })).toHaveLength(1)
  })

  it('keeps the funding and settings of a member that has any order on record', async () => {
    const db = await legacyFleet()
    const ids = platformFleetIds('tmpl_loss_guard')
    await db.execution.create({ data: { id: 'exe_lg', userId: ids.userId, portfolioId: ids.portfolioId, botId: ids.botId, ticker: 'SPY', direction: 'buy', quantity: 1, price: 728.08, status: 'queued' } })
    const res = await ensurePlatformFleet({ prismaClient: db, includeAiPersonalities: false })
    expect(res.find((r) => r.templateId === 'tmpl_loss_guard').aligned).toBeUndefined()
    expect(await db.portfolioCashEntry.findMany({ where: { portfolioId: ids.portfolioId } })).toHaveLength(0)
    expect((await db.bot.findUnique({ where: { id: ids.botId } })).config).toMatchObject({ tickers: ['SPY'], allocatedAmount: 10000 })
  })

  it('leaves members already provisioned at opening capital untouched', async () => {
    const db = createMemoryPrisma()
    for (const t of templates) await db.botTemplate.create({ data: t })
    await ensurePlatformFleet({ prismaClient: db, includeAiPersonalities: false })
    const res = await ensurePlatformFleet({ prismaClient: db, includeAiPersonalities: false })
    expect(res.filter((r) => r.aligned)).toHaveLength(0)
    expect(await db.portfolioCashEntry.findMany({})).toHaveLength(0)
  })
})
