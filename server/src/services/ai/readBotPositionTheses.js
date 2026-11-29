import prisma from '../../loaders/prisma.js'
import { loadBotFills } from '../botAccountingService.js'
import { buildPositionTheses } from './positionThesis.js'
import { STRATEGY_ID } from './strategies/catalystMomentumStrategy.js'
import { AI_STOCK_TRADER_STRATEGY_ID } from './strategies/aiStockTraderStrategy.js'

const AI_TEMPLATES = new Set([STRATEGY_ID, AI_STOCK_TRADER_STRATEGY_ID])

export function isAiPaperTemplate(templateId) {
  return AI_TEMPLATES.has(templateId)
}

export async function readBotPositionTheses(bot, {
  prismaClient = prisma,
  fillLoader = loadBotFills
} = {}) {
  if (!isAiPaperTemplate(bot?.templateId)) return []
  const [events, fills] = await Promise.all([
    prismaClient.botEvent.findMany({
      where: { botId: bot.id, type: 'decision_made' },
      orderBy: { createdAt: 'desc' },
      take: 100
    }),
    fillLoader(bot.id, { prismaClient })
  ])
  return buildPositionTheses({
    researchEvents: events,
    fills: Array.isArray(fills) ? fills : [],
    paused: bot.enabled !== true
  })
}
