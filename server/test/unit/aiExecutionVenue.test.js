import { describe, expect, it, vi } from 'vitest'
import { queueStockTraderPaperOrders } from '../../src/services/ai/stockTraderExecutionService.js'
import { AI_STOCK_TRADER_STRATEGY_ID, createAiStockTraderConfig } from '../../src/services/ai/strategies/aiStockTraderStrategy.js'
import { processPendingAiExecutions } from '../../src/services/ai/aiBotService.js'
import {
  assertAiBotCanBind,
  assertAiExecutionVenue,
  evaluateAiLiveActivation
} from '../../src/services/ai/aiExecutionVenue.js'
import { disconnectUserBrokerConnections } from '../../src/services/accountDomainService.js'
import { runAiPaperFleet } from '../../src/jobs/aiPaperFleetJob.js'

const session = '2026-11-25'

function orderInput(environment) {
  const bot = {
    id: 'bot-x', userId: 'user-x', portfolioId: 'portfolio-x', enabled: true,
    templateId: AI_STOCK_TRADER_STRATEGY_ID, config: createAiStockTraderConfig()
  }
  const portfolio = { id: 'portfolio-x', userId: 'user-x', environment, cashBalance: 10000 }
  const screening = { asOfSession: session, shortlist: [{ symbol: 'AAPL', eligible: true, inUniverse: true, indicators: { price: 100 } }] }
  const portfolioSnapshot = { asOfSession: session, cash: 10000, positions: [] }
  const research = {
    ok: true, eventId: 'req-1',
    decision: { asOfSession: session, actionable: [{ symbol: 'AAPL', action: 'BUY', confidence: 0.8, targetAllocationPct: 0.1 }] }
  }
  const tx = vi.fn()
  return { bot, portfolio, screening, portfolioSnapshot, research, prismaClient: { $transaction: tx }, tx }
}

describe('AI execution venue', () => {
  it('defers legacy queued AI orders without broker or execution writes', async () => {
    expect(assertAiExecutionVenue({ id: 'paper-portfolio', environment: 'internal_sim' }).venue).toBe('internal_sim')
    let row = {
      id: 'paper-exec-1', userId: 'paper-user', botId: 'paper-bot', portfolioId: 'paper-portfolio',
      clientOrderId: 'paper-client-1', ticker: 'AAPL', direction: 'buy',
      quantity: 2, price: 100, status: 'queued', attempts: 0, simSession: session, sourceType: 'AI_FORWARD'
    }
    const db = {
      execution: {
        findMany: vi.fn(async ({ where }) => where.status === 'queued' && row.status === 'queued' ? [{ ...row }] : []),
        findFirst: vi.fn(async () => ({ ...row })),
        updateMany: vi.fn(async ({ data }) => {
          row = { ...row, ...data, attempts: row.attempts + (data.attempts?.increment || 0) }
          return { count: 1 }
        })
      },
      executionAudit: {
        findFirst: vi.fn(async () => ({ eventType: 'execution_created', metadata: { entryType: 'next_open' } })),
        create: vi.fn(async ({ data }) => data)
      },
      bot: { findUnique: vi.fn(async () => null) },
      $transaction: async fn => fn(db)
    }
    const broker = { submitOrder: vi.fn() }
    const result = await processPendingAiExecutions('paper-bot', {
      currentSession: session,
      prismaClient: db,
      engine: { getSessionClose: async () => ({ session, open: 105, close: 110 }) }
    })
    expect(result.filledExecutions).toHaveLength(0)
    expect(row.status).toBe('queued')
    expect(row.filledPrice).toBeUndefined()
    expect(db.execution.updateMany).not.toHaveBeenCalled()
    expect(broker.submitOrder).not.toHaveBeenCalled()
  })

  it('rejects a live portfolio before any broker call', async () => {
    const input = orderInput('alpaca_live')
    const broker = { submitOrder: vi.fn() }
    await expect(queueStockTraderPaperOrders(input)).rejects.toThrow(/live portfolio/)
    expect(input.tx).not.toHaveBeenCalled()
    expect(broker.submitOrder).not.toHaveBeenCalled()
    expect(evaluateAiLiveActivation().eligible).toBe(false)
  })

  it('rejects broker paper without touching simulated cash', async () => {
    const input = orderInput('alpaca_paper')
    await expect(queueStockTraderPaperOrders(input)).rejects.toThrow(/separate portfolio/)
    expect(input.tx).not.toHaveBeenCalled()
    expect(input.portfolio.cashBalance).toBe(10000)
  })

  it('refuses to move a simulated bot onto a brokerage portfolio', () => {
    const sim = { id: 'sim', environment: 'internal_sim' }
    const paper = { id: 'paper', environment: 'alpaca_paper' }
    expect(() => assertAiBotCanBind(paper, sim)).toThrow(/different bot/)
    expect(assertAiBotCanBind(sim).venue).toBe('internal_sim')
  })

  it('leaves an internal simulated bot enabled when brokerage credentials fail', async () => {
    const bots = [
      { id: 'bot-sim', portfolioId: 'sim', enabled: true, userId: 'user-1', deletedAt: null },
      { id: 'bot-paper', portfolioId: 'paper', enabled: true, userId: 'user-1', deletedAt: null }
    ]
    const halted = []
    const db = {
      brokerConnection: {
        findMany: async () => [{ id: 'bc', userId: 'user-1', status: 'active' }],
        update: async () => ({})
      },
      portfolio: {
        findMany: async () => [
          { id: 'sim', environment: 'internal_sim', brokerConnectionId: 'bc', userId: 'user-1' },
          { id: 'paper', environment: 'alpaca_paper', brokerConnectionId: 'bc', userId: 'user-1' }
        ],
        update: async ({ where }) => { halted.push(where.id); return {} }
      },
      bot: {
        findMany: async ({ where }) => bots.filter(bot => bot.portfolioId === where.portfolioId && bot.enabled),
        update: async ({ where, data }) => {
          bots.find(bot => bot.id === where.id).enabled = data.enabled
          return {}
        }
      },
      $transaction: async fn => fn(db)
    }
    const result = await disconnectUserBrokerConnections('user-1', { prismaClient: db })
    expect(result.portfoliosHalted).toBe(1)
    expect(halted).toEqual(['paper'])
    expect(bots.find(bot => bot.id === 'bot-sim').enabled).toBe(true)
    expect(bots.find(bot => bot.id === 'bot-paper').enabled).toBe(false)
  })

  it('maps halted brokerage credentials to the halted lifecycle', async () => {
    const settle = vi.fn()
    const bot = {
      templateId: AI_STOCK_TRADER_STRATEGY_ID, enabled: true, deletedAt: null,
      config: { mode: 'paper' }
    }
    const result = await runAiPaperFleet({ settlePaperOrders: async () => [], simulateSyncs: async () => [],
      pass: 'open',
      now: new Date('2026-11-25T14:50:00Z'),
      listBots: async () => [
        { ...bot, id: 'bot_personal_ai_halt', portfolio: { environment: 'internal_sim', status: 'halted_credentials' } },
        { ...bot, id: 'bot_personal_ai_ok', portfolio: { environment: 'internal_sim', status: 'active' } }
      ],
      settle,
      researchPersonal: vi.fn()
    })
    expect(result.bots.find(row => row.botId === 'bot_personal_ai_halt').reason).toBe('halted')
    expect(settle).toHaveBeenCalledTimes(1)
  })
})
