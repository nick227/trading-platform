import { describe, expect, it } from 'vitest'
import { describeRuntimeSchedule, runtimeSlots } from '../../src/services/community/personalitySchedule.js'
import { createCloneScheduleService } from '../../src/services/community/cloneSchedule.js'
import { CommunityValidationError } from '../../src/services/community/errors.js'

const profile = {
  id: 'prof_1', handle: 'momentum-ai', displayName: 'Momentum', profileKind: 'platform_personality',
  visibility: 'public', status: 'active', ownerUserId: 'usr_platform', featuredPortfolioId: 'port_1'
}
const bot = {
  id: 'bot_platform_momentum', templateId: 'tmpl_ai_catalyst_momentum', botType: 'strategy_based',
  enabled: true, portfolioId: 'port_1', userId: 'usr_platform', config: { allocatedAmount: 25000 }
}

describe('runtimeSlots', () => {
  it('uses the fleet clock for an AI bot and market hours for a rule bot', () => {
    expect(runtimeSlots(bot).map(slot => slot.time)).toEqual(['09:50', '18:30'])
    expect(runtimeSlots({ templateId: 'tmpl_momentum_buy', botType: 'rule_based' })[0]).toMatchObject({
      slotKey: 'session_watch', time: '09:30', target: { refType: 'bot_template', templateId: 'tmpl_momentum_buy' }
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

describe('clone schedule', () => {
  it('installs the existing paper schedule and does not create a bot', async () => {
    const writes = []
    const db = {
      publicProfile: { findUnique: async () => profile },
      bot: { findMany: async () => [bot], create: async () => { throw new Error('bot created') } },
      schedulePackage: { findFirst: async () => null },
      programInstallation: { findFirst: async () => null }
    }
    const repo = {
      createSchedulePackage: async (owner, input) => {
        writes.push(['package', owner, input.manifest.slots.map(slot => slot.slotKey)])
        return { package: { id: 'pkg_1', latestVersionId: 'schv_1' } }
      },
      installSchedule: async (userId, input) => {
        writes.push(['install', userId, input.packageId, input.agentBindings ?? null])
        return { id: 'inst_1', revision: 0, pinnedVersionId: 'schv_1' }
      }
    }
    const service = createCloneScheduleService({ db, repo })
    const cloned = await service.clone('usr_reader', 'momentum-ai', { approved: true })
    expect(cloned).toMatchObject({ packageId: 'pkg_1', paperOnly: true, executesAutomatically: false, sourceUnchanged: true })
    expect(writes).toEqual([
      ['package', 'usr_platform', ['settle_open', 'close_cycle']],
      ['install', 'usr_reader', 'pkg_1', null]
    ])
  })

  it('refuses a clone that was not approved', async () => {
    const service = createCloneScheduleService({ db: {}, repo: {} })
    await expect(service.clone('usr_reader', 'momentum-ai', {})).rejects.toBeInstanceOf(CommunityValidationError)
  })
})
