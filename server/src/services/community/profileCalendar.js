/**
 * Read-only month for a public profile. History is that profile's simulated
 * record. Upcoming days repeat the bot clock already used on the personal calendar.
 */
import prisma from '../../loaders/prisma.js'
import { normalizePortfolioEnvironment, PORTFOLIO_ENVIRONMENTS } from '../accountDomainService.js'
import { CommunityNotFoundError } from './errors.js'
import { lookupHandle } from './profileDomain.js'
import { recordCalendarActivity } from './calendarRecords.js'
import { runtimeSlots, shownBots } from './personalitySchedule.js'
import {
  buildMonthDays,
  calendarBounds,
  calendarToday,
  parseMonth
} from './scheduleCalendar.js'

const etDate = value => new Date(value).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })

export async function getProfileCalendar(handle, { month, now = new Date(), prismaClient = prisma } = {}) {
  const profile = await prismaClient.publicProfile.findUnique({ where: { handle: lookupHandle(String(handle || '')) } })
  if (!profile || profile.status !== 'active' || profile.visibility !== 'public') {
    throw new CommunityNotFoundError('Profile not found')
  }
  const range = parseMonth(month, now)
  const today = calendarToday(now)
  const { from, to } = calendarBounds(range)
  const { days, push } = buildMonthDays(range, today)
  const portfolio = profile.featuredPortfolioId
    ? await prismaClient.portfolio.findUnique({ where: { id: profile.featuredPortfolioId } })
    : null
  const paper = portfolio
    && portfolio.userId === profile.ownerUserId
    && normalizePortfolioEnvironment(portfolio) === PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM
  const bots = paper
    ? await prismaClient.bot.findMany({
      where: { portfolioId: portfolio.id, userId: profile.ownerUserId, deletedAt: null },
      select: { id: true, name: true, enabled: true, botType: true, templateId: true }
    })
    : []
  const shown = shownBots(profile.profileKind, bots)
  const shownIds = shown.map(bot => bot.id)
  const botName = new Map(shown.map(bot => [bot.id, bot.name]))
  const [fills, events, publications] = await Promise.all([
    shownIds.length ? prismaClient.execution.findMany({
      where: { portfolioId: portfolio.id, userId: profile.ownerUserId, botId: { in: shownIds }, status: 'filled', filledAt: { gte: from, lt: to } },
      orderBy: { filledAt: 'asc' },
      take: 500,
      select: { id: true, botId: true, ticker: true, direction: true, filledQuantity: true, filledPrice: true, filledAt: true }
    }) : [],
    shownIds.length ? prismaClient.botEvent.findMany({
      where: { botId: { in: shownIds }, createdAt: { gte: from, lt: to }, type: { in: ['decision_made', 'execution_blocked_by_risk', 'signal_hold'] } },
      orderBy: { createdAt: 'asc' },
      take: 500,
      select: { botId: true, type: true, detail: true, createdAt: true, metadata: true }
    }) : [],
    prismaClient.publicResearchPublication.findMany({
      where: { profileId: profile.id, sessionDate: { gte: range.first, lte: range.last } },
      orderBy: { publishedAt: 'asc' },
      take: 50
    })
  ])
  recordCalendarActivity(days, { fills, events, sessions: [], botName, partnerName: new Map(), etDate, push })
  for (const publication of publications) {
    const day = days.get(publication.sessionDate)
    if (!day) continue
    day.activity.research += 1
    push(publication.sessionDate, day.items, {
      kind: 'research',
      at: publication.publishedAt,
      label: publication.headline,
      summary: publication.summary,
      conclusions: Array.isArray(publication.payload?.conclusions) ? publication.payload.conclusions : [],
      revisions: Array.isArray(publication.payload?.hypothesisRevisions) ? publication.payload.hypothesisRevisions : [],
      outcomes: Array.isArray(publication.payload?.outcomes) ? publication.payload.outcomes : []
    })
  }
  for (const day of days.values()) {
    if (day.date < today || !day.tradingDay) continue
    for (const bot of shown.filter(item => item.enabled)) {
      for (const slot of runtimeSlots(bot)) {
        push(day.date, day.scheduled, {
          kind: slot.cadence.windowEt === 'post_close' ? 'research' : slot.cadence.windowEt === 'intraday' ? 'watch' : 'settle',
          time: slot.time,
          label: slot.title,
          botName: bot.name
        })
      }
    }
  }
  for (const day of days.values()) {
    day.scheduled.sort((a, b) => a.time.localeCompare(b.time))
    day.items.sort((a, b) => new Date(a.at) - new Date(b.at))
  }
  return {
    month: range.key,
    today,
    timezone: 'America/New_York',
    readOnly: true,
    paperOnly: true,
    days: [...days.values()]
  }
}
