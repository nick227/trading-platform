import { describe, expect, it } from 'vitest'
import { getProfileCalendar } from '../../src/services/community/profileCalendar.js'

const profile = {
  id: 'prof_1', handle: 'momentum-ai', profileKind: 'platform_personality',
  visibility: 'public', status: 'active', ownerUserId: 'usr_platform', featuredPortfolioId: 'port_1'
}
const bot = {
  id: 'bot_local', name: 'Momentum', enabled: true, botType: 'strategy_based', templateId: 'tmpl_ai_catalyst_momentum'
}

describe('getProfileCalendar', () => {
  it('shows recorded paper trades and the bot clock without private research', async () => {
    const db = {
      publicProfile: { findUnique: async () => profile },
      portfolio: { findUnique: async () => ({ id: 'port_1', userId: 'usr_platform', environment: 'internal_sim', accountKind: 'internal_sim' }) },
      bot: { findMany: async () => [bot] },
      execution: { findMany: async () => [{ id: 'exe_1', botId: bot.id, ticker: 'SPY', direction: 'buy', filledQuantity: 2, filledPrice: 100, filledAt: new Date('2026-11-24T15:00:00Z') }] },
      botEvent: { findMany: async () => [] },
      publicResearchPublication: { findMany: async () => [] },
      researchSession: { findMany: async () => { throw new Error('private research queried') } }
    }
    const calendar = await getProfileCalendar('momentum-ai', { month: '2026-11', now: new Date('2026-11-24T15:00:00Z'), prismaClient: db })
    const day = calendar.days.find(item => item.date === '2026-11-24')
    expect(day.items.map(item => item.label)).toContain('Bought 2 SPY')
    expect(day.scheduled.map(item => item.time)).toEqual(['09:50', '18:30'])
    expect(calendar.readOnly).toBe(true)
    expect(calendar.paperOnly).toBe(true)
  })
})
