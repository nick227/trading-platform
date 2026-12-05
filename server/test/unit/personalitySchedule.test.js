import { describe, expect, it } from 'vitest'
import { describeRuntimeSchedule, runtimeSlots } from '../../src/services/community/personalitySchedule.js'

const bot = {
  id: 'bot_platform_momentum', templateId: 'tmpl_ai_catalyst_momentum', botType: 'strategy_based',
  enabled: true, portfolioId: 'port_1', userId: 'usr_platform', config: { allocatedAmount: 25000 }
}

describe('runtimeSlots', () => {
  it('uses the fleet clock for an AI bot and market hours for a rule bot', () => {
    expect(runtimeSlots(bot).map(slot => slot.time)).toEqual(['09:50', '18:30'])
    expect(runtimeSlots({ templateId: 'tmpl_momentum_buy', botType: 'rule_based' })[0]).toMatchObject({
      slotKey: 'session_watch', time: '16:30', target: { refType: 'bot_template', templateId: 'tmpl_momentum_buy' }
    })
    expect(runtimeSlots({ botType: 'rule_based' })).toEqual([])
  })

  it('marks a paused bot inactive without dropping its configured activities', () => {
    const described = describeRuntimeSchedule([{ ...bot, name: 'Momentum', status: 'paused', templateId: bot.templateId, botType: bot.botType }])
    expect(described.cloneable).toBe(true)
    expect(described.slots.every(slot => slot.active === false)).toBe(true)
    expect(described.executesAutomatically).toBe(false)
  })
})
