/**
 * Site personality profiles over EXISTING platform bots.
 *
 * Adopts bots that already run on TradeLoom-owned internal_sim portfolios (AI Stock Trader,
 * AI Momentum, and the rule-strategy fleet). It never creates bots, portfolios, users or fills:
 * a profile is a public identity pointing at a portfolio that already has a recorded history.
 * Text comes from the bot's template and, for AI bots, the registered definition. Nothing is invented.
 */
import prisma from '../../loaders/prisma.js'
import { defaultAiBotDefinitionRegistry } from '../ai/botDefinitions.js'
import { isPlatformUserId, platformFleetIds, PLATFORM_FLEET_TEMPLATE_IDS } from '../platformFleetService.js'
import { PLATFORM_BOT_ID } from '../ai/aiBotService.js'
import { AI_STOCK_TRADER_PLATFORM_BOT_ID } from '../ai/strategies/aiStockTraderStrategy.js'
import { normalizePortfolioEnvironment, PORTFOLIO_ENVIRONMENTS } from '../accountDomainService.js'
import { formatHandle } from './profileDomain.js'
import { canonicalProfileHandle, getPersonalityByBotId, personalityStarter, AI_PERSONALITY_ROSTER } from './personalityRoster.js'
import { publishRecordedProfileResearch } from './platformProfileResearch.js'

// Handles for bots whose natural slug is reserved or unclear. Everything else derives from the template name.
export const CANONICAL_PLATFORM_BOT_IDS = new Set([
  PLATFORM_BOT_ID,
  AI_STOCK_TRADER_PLATFORM_BOT_ID,
  ...AI_PERSONALITY_ROSTER.map(p => p.botId),
  ...PLATFORM_FLEET_TEMPLATE_IDS.map(templateId => platformFleetIds(templateId).botId)
])

const HANDLE_OVERRIDES = Object.freeze({
  tmpl_ai_stock_trader: 'stock-trader-ai',
  tmpl_ai_catalyst_momentum: 'momentum-ai'
})

const slugify = text => String(text ?? '')
  .toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

export function platformHandleFor(bot, template) {
  const personality = getPersonalityByBotId(bot?.id)
  if (personality) return personality.handle
  const override = HANDLE_OVERRIDES[bot.templateId]
  const slug = override || slugify(template?.name ?? bot.name) || slugify(bot.templateId?.replace(/^tmpl_/, ''))
  // Rule-based bots keep their own strategy slug and never alias onto an AI analyst handle.
  return formatHandle(bot.botType === 'rule_based' ? slug : canonicalProfileHandle(slug))
}

function aiDefinitionFor(bot) {
  const id = bot.config?.strategyId
  const version = bot.config?.strategyVersion
  return id && version ? defaultAiBotDefinitionRegistry.get(id, version) : null
}

export function buildPersonalityDraft(bot, template, { now = new Date() } = {}) {
  const isAi = bot.botType === 'strategy_based'
  const definition = isAi ? aiDefinitionFor(bot) : null
  const tags = [isAi ? 'AI research' : 'Rules-based', ...(Array.isArray(template?.tags) ? template.tags : [])]
  const unique = [...new Set(tags.map(t => String(t).trim()).filter(Boolean))].slice(0, 8)
  const handle = platformHandleFor(bot, template)
  const starter = personalityStarter(handle)
  return {
    handle,
    displayName: starter?.name ?? template?.name ?? bot.name,
    profileKind: 'platform_personality',
    visibility: 'public',
    headline: starter?.personality ?? ((template?.description ?? '').slice(0, 240) || null),
    philosophy: definition ? `${definition.objective}\n\n${definition.philosophy}` : (template?.description ?? null),
    methodologyTags: unique,
    featuredPortfolioId: bot.portfolioId,
    broadcasting: true,
    broadcastingSince: now
  }
}

async function ownedAgent(prismaClient, userId) {
  const partner = await prismaClient.researchPartner.findFirst({
    where: { userId, status: { not: 'archived' } },
    orderBy: { createdAt: 'asc' }
  })
  if (!partner) return null
  const taken = await prismaClient.publicProfile.findFirst({ where: { researchPartnerId: partner.id } })
  return taken ? null : partner.id
}

/**
 * Plans (and with apply=true, creates) one profile per existing platform bot.
 * Bots without a TradeLoom-owned internal_sim portfolio, or already profiled, are skipped.
 * An existing research partner can be linked. No bot, user, portfolio, or partner is created.
 */
export async function adoptPlatformPersonalities({ prismaClient = prisma, apply = false, now = new Date() } = {}) {
  const bots = await prismaClient.bot.findMany({
    where: { deletedAt: null, templateId: { not: null }, userId: { startsWith: 'usr_platform_' } },
    include: { portfolio: true, template: true },
    orderBy: { createdAt: 'asc' }
  })
  const results = []
  const claimedHandles = new Set()
  for (const bot of bots) {
    const row = { botId: bot.id, templateId: bot.templateId }
    if (!isPlatformUserId(bot.userId) || normalizePortfolioEnvironment(bot.portfolio) !== PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM) {
      results.push({ ...row, status: 'skipped', reason: 'not_platform_internal_sim' })
      continue
    }
    if (!CANONICAL_PLATFORM_BOT_IDS.has(bot.id) && !(bot.botType === 'rule_based' && bot.id === platformFleetIds(bot.templateId).botId)) {
      results.push({ ...row, status: 'skipped', reason: 'not_canonical_platform_bot' })
      continue
    }
    let draft
    try { draft = buildPersonalityDraft(bot, bot.template, { now }) } catch (err) {
      results.push({ ...row, status: 'skipped', reason: `invalid_handle:${err.message}` })
      continue
    }
    const existing = await prismaClient.publicProfile.findFirst({
      where: { ownerUserId: bot.userId, featuredPortfolioId: bot.portfolioId }
    })
    if (existing) {
      let broadcastingEnabled = false
      if (
        apply
        && existing.broadcasting === false
        && existing.broadcastingSince == null
        && existing.revision === 0
        && existing.profileKind === 'platform_personality'
        && existing.visibility === 'public' && existing.status === 'active'
        && typeof prismaClient.publicProfile?.updateMany === 'function'
      ) {
        const changed = await prismaClient.publicProfile.updateMany({
          where: { id: existing.id, revision: 0, broadcasting: false, broadcastingSince: null },
          data: { broadcasting: true, broadcastingSince: now, revision: { increment: 1 } }
        })
        broadcastingEnabled = changed.count === 1
      }
      const published = apply ? await publishRecordedProfileResearch(prismaClient, existing, bot.id) : 0
      results.push({ ...row, status: 'exists', handle: existing.handle, publishedResearch: published, broadcastingEnabled })
      continue
    }
    const clash = claimedHandles.has(draft.handle)
      || await prismaClient.publicProfile.findUnique({ where: { handle: draft.handle } })
    if (clash) {
      results.push({ ...row, status: 'skipped', reason: 'handle_taken', handle: draft.handle })
      continue
    }
    claimedHandles.add(draft.handle)
    const researchPartnerId = await ownedAgent(prismaClient, bot.userId)
    let profile = null
    if (apply) {
      profile = await prismaClient.publicProfile.create({
        data: { ownerUserId: bot.userId, status: 'active', ...draft, ...(researchPartnerId ? { researchPartnerId } : {}) }
      })
      row.publishedResearch = await publishRecordedProfileResearch(prismaClient, profile, bot.id)
    }
    results.push({
      ...row,
      status: apply ? 'created' : 'would_create',
      handle: draft.handle,
      displayName: draft.displayName,
      researchPartnerId: researchPartnerId ?? null
    })
  }
  return { applied: apply, results }
}
