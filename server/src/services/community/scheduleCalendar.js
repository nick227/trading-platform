/**
 * Unified schedule & activity calendar for one signed-in user.
 *
 * Past days aggregate what actually happened: simulated fills, bot decisions, risk holds,
 * completed research sessions. Upcoming days project only schedules that already exist:
 * the AI fleet clock for the user's enabled AI bots, active research monitors, and pending
 * proposal deadlines. Nothing is invented, and schedule imports are not part of this read.
 */
import prisma from '../../loaders/prisma.js'
import { AI_FLEET_CLOCK } from '../ai/aiFleetClock.js'
import { isExchangeEarlyClose, isExchangeTradingDay } from '../../utils/marketCalendar.js'
import { CommunityValidationError } from './errors.js'

const TZ = 'America/New_York'
const PENDING_PROPOSAL = ['pending_veto', 'pending_approval']
const ITEM_CAP = 30
const etDate = d => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ })
const pad = n => String(n).padStart(2, '0')

export function parseMonth(raw, now = new Date()) {
  const m = raw == null || raw === '' ? etDate(now).slice(0, 7) : String(raw)
  const match = /^(\d{4})-(\d{2})$/.exec(m)
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) {
    throw new CommunityValidationError('month must be YYYY-MM', { field: 'month' })
  }
  const year = Number(match[1]); const month = Number(match[2])
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return { key: m, year, month, first: `${m}-01`, last: `${m}-${pad(last)}`, days: last }
}

const clock = (hour, minute) => `${pad(hour)}:${pad(minute)}`

export async function getUserCalendar(userId, { month, now = new Date(), prismaClient = prisma } = {}) {
  const range = parseMonth(month, now)
  const today = etDate(now)
  // Pad the UTC window so ET-day boundaries never clip an event.
  const from = new Date(Date.parse(`${range.first}T00:00:00Z`) - 86_400_000)
  const to = new Date(Date.parse(`${range.last}T00:00:00Z`) + 2 * 86_400_000)

  const [bots, partners] = await Promise.all([
    prismaClient.bot.findMany({ where: { userId, deletedAt: null }, select: { id: true, name: true, enabled: true, botType: true, templateId: true } }),
    prismaClient.researchPartner.findMany({ where: { userId, status: { not: 'archived' } }, select: { id: true, name: true } })
  ])
  const botIds = bots.map(b => b.id)
  const partnerIds = partners.map(p => p.id)
  const botName = new Map(bots.map(b => [b.id, b.name]))
  const partnerName = new Map(partners.map(p => [p.id, p.name]))

  const [fills, events, sessions, monitors, proposals] = await Promise.all([
    prismaClient.execution.findMany({
      where: { userId, status: 'filled', filledAt: { gte: from, lt: to } },
      orderBy: { filledAt: 'asc' }, take: 2000,
      select: { id: true, botId: true, ticker: true, direction: true, filledQuantity: true, filledPrice: true, filledAt: true }
    }),
    botIds.length ? prismaClient.botEvent.findMany({
      where: { botId: { in: botIds }, createdAt: { gte: from, lt: to }, type: { in: ['decision_made', 'execution_blocked_by_risk', 'signal_hold'] } },
      orderBy: { createdAt: 'asc' }, take: 3000,
      select: { botId: true, type: true, detail: true, createdAt: true }
    }) : [],
    partnerIds.length ? prismaClient.researchSession.findMany({
      where: {
        partnerId: { in: partnerIds },
        viewerUserId: null,
        OR: [
          { status: 'completed', completedAt: { gte: from, lt: to } },
          { status: 'queued', createdAt: { gte: from, lt: to } }
        ]
      },
      orderBy: { createdAt: 'asc' }, take: 500,
      select: { id: true, partnerId: true, question: true, status: true, createdAt: true, completedAt: true }
    }) : [],
    partnerIds.length ? prismaClient.researchMonitor.findMany({
      where: { partnerId: { in: partnerIds }, status: 'active' },
      select: { id: true, partnerId: true, name: true, cadence: true, nextCheckAt: true }
    }) : [],
    prismaClient.copilotProposal.findMany({
      where: { userId, status: { in: PENDING_PROPOSAL } },
      select: { id: true, botId: true, symbol: true, action: true, deadlineAt: true }
    })
  ])

  const days = new Map()
  for (let i = 1; i <= range.days; i++) {
    const date = `${range.key}-${pad(i)}`
    days.set(date, {
      date,
      isToday: date === today,
      isFuture: date > today,
      tradingDay: isExchangeTradingDay(date),
      earlyClose: isExchangeEarlyClose(date),
      activity: { fills: 0, decisions: 0, riskHolds: 0, research: 0 },
      items: [],
      scheduled: []
    })
  }
  const push = (date, list, entry) => {
    const day = days.get(date)
    if (day && list.length < ITEM_CAP) list.push(entry)
  }

  for (const f of fills) {
    const date = etDate(f.filledAt); const day = days.get(date)
    if (!day) continue
    day.activity.fills += 1
    push(date, day.items, {
      kind: 'fill', at: f.filledAt, botId: f.botId, botName: botName.get(f.botId) ?? null,
      label: `${String(f.direction).toLowerCase() === 'buy' ? 'Bought' : 'Sold'} ${Number(f.filledQuantity)} ${String(f.ticker).toUpperCase()}`,
      price: Number(f.filledPrice)
    })
  }
  for (const e of events) {
    const date = etDate(e.createdAt); const day = days.get(date)
    if (!day) continue
    const hold = e.type === 'execution_blocked_by_risk'
    if (hold) day.activity.riskHolds += 1; else day.activity.decisions += 1
    push(date, day.items, {
      kind: hold ? 'risk_hold' : 'decision', at: e.createdAt, botId: e.botId, botName: botName.get(e.botId) ?? null,
      label: hold ? 'Risk check held a trade' : String(e.detail ?? 'Decision').slice(0, 140)
    })
  }
  for (const s of sessions) {
    const queued = s.status === 'queued'
    const date = etDate(queued ? s.createdAt : s.completedAt); const day = days.get(date)
    if (!day) continue
    if (queued) {
      push(date, day.items, {
        kind: 'research_queued', at: s.createdAt, agentName: partnerName.get(s.partnerId) ?? null,
        label: `Research queued: ${String(s.question).slice(0, 110)}`
      })
    } else {
      day.activity.research += 1
      push(date, day.items, {
        kind: 'research', at: s.completedAt, agentName: partnerName.get(s.partnerId) ?? null,
        label: `Research completed: ${String(s.question).slice(0, 110)}`
      })
    }
  }

  // Upcoming: only schedules that are really armed.
  const aiBots = bots.filter(b => b.enabled && b.botType === 'strategy_based')
  const ruleBots = bots.filter(b => b.enabled && b.botType === 'rule_based')
  const clocksOn = process.env.ENABLE_AI_SCHEDULER !== 'false'
  for (const day of days.values()) {
    if (day.date < today || !day.tradingDay) continue
    if (clocksOn) {
      for (const b of aiBots) {
        push(day.date, day.scheduled, { kind: 'settle', time: clock(AI_FLEET_CLOCK.open.hour, AI_FLEET_CLOCK.open.minute), label: 'Settle accepted simulated orders', botId: b.id, botName: b.name })
        push(day.date, day.scheduled, { kind: 'research', time: clock(AI_FLEET_CLOCK.close.hour, AI_FLEET_CLOCK.close.minute), label: 'Post-close research cycle', botId: b.id, botName: b.name })
      }
    }
    if (ruleBots.length) {
      push(day.date, day.scheduled, { kind: 'watch', time: '09:30', label: `${ruleBots.length} rule ${ruleBots.length === 1 ? 'bot evaluates' : 'bots evaluate'} during market hours` })
    }
  }
  for (const m of monitors) {
    const date = m.nextCheckAt ? etDate(m.nextCheckAt) : null
    if (date && date >= today) {
      push(date, days.get(date)?.scheduled ?? [], { kind: 'monitor', time: new Date(m.nextCheckAt).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }), label: `Evidence check: ${m.name}`, agentName: partnerName.get(m.partnerId) ?? null })
    }
  }
  for (const p of proposals) {
    const date = etDate(p.deadlineAt)
    push(date, days.get(date)?.scheduled ?? [], { kind: 'proposal_deadline', time: new Date(p.deadlineAt).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }), label: `Review deadline: ${p.action} ${p.symbol}`, botId: p.botId, botName: botName.get(p.botId) ?? null })
  }
  for (const day of days.values()) {
    day.scheduled.sort((a, b) => a.time.localeCompare(b.time))
    day.items.sort((a, b) => new Date(a.at) - new Date(b.at))
  }

  return {
    month: range.key,
    today,
    timezone: TZ,
    days: [...days.values()],
    programs: {
      aiBots: aiBots.length,
      ruleBots: ruleBots.length,
      pausedBots: bots.filter(b => !b.enabled).length,
      researchAgents: partnerIds.length,
      activeMonitors: monitors.length,
      pendingProposals: proposals.length
    },
    schedulerOn: clocksOn,
    gates: {
      scheduleImport: { available: false, reason: 'schedule_dispatch_pending' },
      publicConversation: { available: false, reason: 'conversational_runtime_pending' }
    }
  }
}
