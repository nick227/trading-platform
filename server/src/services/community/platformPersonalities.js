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
import { isPlatformUserId } from '../platformFleetService.js'
import { normalizePortfolioEnvironment, PORTFOLIO_ENVIRONMENTS } from '../accountDomainService.js'
import { normalizeHandle } from './profileDomain.js'

// Handles for bots whose natural slug is reserved or unclear. Everything else derives from the template name.
const HANDLE_OVERRIDES = Object.freeze({
  tmpl_ai_stock_trader: 'stock-trader-ai',
  tmpl_ai_catalyst_momentum: 'momentum-ai'
})

const slugify = text => String(text ?? '')
  .toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

export function platformHandleFor(bot, template) {
  const override = HANDLE_OVERRIDES[bot.templateId]
  if (override) return normalizeHandle(override)
  const slug = slugify(template?.name ?? bot.name) || slugify(bot.templateId?.replace(/^tmpl_/, ''))
  return normalizeHandle(slug)
}

function aiDefinitionFor(bot) {
  const id = bot.config?.strategyId
  const version = bot.config?.strategyVersion
  return id && version ? defaultAiBotDefinitionRegistry.get(id, version) : null
}

export function buildPersonalityDraft(bot, template) {
  const isAi = bot.botType === 'strategy_based'
  const definition = isAi ? aiDefinitionFor(bot) : null
  const tags = [isAi ? 'AI research' : 'Rules-based', ...(Array.isArray(template?.tags) ? template.tags : [])]
  const unique = [...new Set(tags.map(t => String(t).trim()).filter(Boolean))].slice(0, 8)
  return {
    handle: platformHandleFor(bot, template),
    displayName: template?.name ?? bot.name,
    profileKind: 'platform_personality',
    visibility: 'public',
    headline: (template?.description ?? '').slice(0, 240) || null,
    philosophy: definition ? `${definition.objective}\n\n${definition.philosophy}` : (template?.description ?? null),
    methodologyTags: unique,
    featuredPortfolioId: bot.portfolioId
  }
}

/**
 * Plans (and with apply=true, creates) one profile per existing platform bot.
 * Bots without a TradeLoom-owned internal_sim portfolio, or already profiled, are skipped.
 */
export async function adoptPlatformPersonalities({ prismaClient = prisma, apply = false } = {}) {
  const bots = await prismaClient.bot.findMany({
    where: { deletedAt: null, templateId: { not: null }, userId: { startsWith: 'usr_platform_' } },
    include: { portfolio: true, template: true },
    orderBy: { createdAt: 'asc' }
  })
  const results = []
  for (const bot of bots) {
    const row = { botId: bot.id, templateId: bot.templateId }
    if (!isPlatformUserId(bot.userId) || normalizePortfolioEnvironment(bot.portfolio) !== PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM) {
      results.push({ ...row, status: 'skipped', reason: 'not_platform_internal_sim' })
      continue
    }
    let draft
    try { draft = buildPersonalityDraft(bot, bot.template) } catch (err) {
      results.push({ ...row, status: 'skipped', reason: `invalid_handle:${err.message}` })
      continue
    }
    const existing = await prismaClient.publicProfile.findFirst({
      where: { ownerUserId: bot.userId, featuredPortfolioId: bot.portfolioId }
    })
    if (existing) {
      results.push({ ...row, status: 'exists', handle: existing.handle })
      continue
    }
    const clash = await prismaClient.publicProfile.findUnique({ where: { handle: draft.handle } })
    if (clash) {
      results.push({ ...row, status: 'skipped', reason: 'handle_taken', handle: draft.handle })
      continue
    }
    if (apply) {
      await prismaClient.publicProfile.create({ data: { ownerUserId: bot.userId, ...draft } })
    }
    results.push({ ...row, status: apply ? 'created' : 'would_create', handle: draft.handle, displayName: draft.displayName })
  }
  return { applied: apply, results }
}
