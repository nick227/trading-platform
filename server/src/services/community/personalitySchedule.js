/**
 * A profile schedule is the clock its existing bot already runs.
 * Nothing here creates a bot or a second scheduler.
 */
import { AI_FLEET_CLOCK } from '../ai/aiFleetClock.js'
import { CANONICAL_PLATFORM_BOT_IDS } from './platformPersonalities.js'
import { platformFleetIds } from '../platformFleetService.js'

const clock = (hour, minute) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`

export function runtimeSlots(bot) {
  if (!bot?.templateId) return []
  const target = { refType: 'bot_template', templateId: bot.templateId }
  if (bot.botType === 'strategy_based') {
    const weekly = bot.config?.research?.cadence === 'weekly' || bot.config?.personality?.cadence === 'weekly'
    return [
      {
        slotKey: 'settle_open',
        title: 'Settle accepted simulated orders',
        category: 'execution',
        cadence: { kind: 'every_session', windowEt: 'market_open' },
        time: clock(AI_FLEET_CLOCK.open.hour, AI_FLEET_CLOCK.open.minute),
        allocationWeightBps: 5000,
        target
      },
      {
        slotKey: 'close_cycle',
        title: weekly ? 'Weekly post-close research cycle' : 'Post-close research cycle',
        category: 'execution',
        cadence: { kind: weekly ? 'weekly' : 'every_session', windowEt: 'post_close' },
        time: clock(AI_FLEET_CLOCK.close.hour, AI_FLEET_CLOCK.close.minute),
        allocationWeightBps: 5000,
        target
      }
    ]
  }
  return [{
    slotKey: 'session_watch',
    title: 'Daily session close evaluation',
    category: 'execution',
    cadence: { kind: 'every_session', windowEt: 'post_close' },
    time: '16:30',
    allocationWeightBps: 10000,
    target
  }]
}

export function describeRuntimeSchedule(bots) {
  const slots = []
  for (const bot of bots || []) {
    for (const slot of runtimeSlots(bot)) {
      slots.push({
        slotKey: slot.slotKey,
        title: slot.title,
        time: slot.time,
        category: slot.category,
        botName: bot.name ?? null,
        active: bot.status ? bot.status === 'running' : bot.enabled !== false
      })
    }
  }
  return { cloneable: slots.length > 0, paperOnly: true, executesAutomatically: false, slots }
}

export function runtimeManifest(bot) {
  const capital = Number(bot.config?.allocatedAmount)
  return {
    ...(Number.isFinite(capital) && capital > 0 ? { recommendedCapital: capital } : {}),
    slots: runtimeSlots(bot).map(({ time, ...slot }) => slot)
  }
}

export function shownBots(profileKind, bots) {
  const canonical = (bots || []).filter(bot =>
    CANONICAL_PLATFORM_BOT_IDS.has(bot.id) || (bot.botType === 'rule_based' && bot.id === platformFleetIds(bot.templateId).botId)
  )
  return profileKind === 'platform_personality' && canonical.length ? canonical : (bots || [])
}
