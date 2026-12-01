import { isResearchBot } from '../../ui/describeBot'
import { get } from '../../api/client'
import { loadBotActivity, toNumberOrNull } from '../../api/services/botDashboardService'
import { normalizeBot } from '../home/homeApi'

const ACTIVITY_BOT_LIMIT = 10

async function settle(promise) {
  try {
    return { ok: true, value: await promise }
  } catch (error) {
    return { ok: false, error }
  }
}

const asArray = (v) => (Array.isArray(v) ? v : Array.isArray(v?.data) ? v.data : [])

/** Site-wide results for one template, from actual bot fills (never a backtest). */
export function normalizeResults(r) {
  if (!r || typeof r !== 'object') return null
  const n = toNumberOrNull
  return {
    bots: n(r.bots) ?? 0,
    runningBots: n(r.runningBots) ?? 0,
    users: n(r.users) ?? 0,
    fills: n(r.fills) ?? 0,
    closedTrades: n(r.closedTrades) ?? 0,
    wins: n(r.wins) ?? 0,
    winRate: n(r.winRate),
    realizedPnl: n(r.realizedPnl),
    unrealizedPnl: n(r.unrealizedPnl),
    totalPnl: n(r.totalPnl),
    capitalInUse: n(r.capitalInUse),
    symbols: Array.isArray(r.symbols) ? r.symbols : [],
    firstSession: r.firstSession ?? null,
    lastSession: r.lastSession ?? null,
    fillSource: r.fillSource ?? null,
    pricesAsOf: r.pricesAsOf ?? null,
  }
}

/** The strategies a signed-in person can start a bot from. Their results live on each strategy's page. */
export async function loadStrategyCatalog() {
  const catalog = await settle(get('/bots/catalog'))
  const templates = catalog.ok
    ? (Array.isArray(catalog.value) ? catalog.value : [...(catalog.value?.ruleBased ?? []), ...(catalog.value?.strategyBased ?? [])])
    : []
  return {
    featured: templates.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description ?? '',
      botType: t.botType,
      available: t.botType === 'rule_based',
      config: t.config && typeof t.config === 'object' ? t.config : {},
      rules: Array.isArray(t.rules) ? t.rules : [],
    })),
    featuredError: catalog.ok ? null : 'Strategies couldn’t be loaded.',
  }
}

/** The signed-in user's bots, with recent activity. */
export async function loadMyBots(portfolioId = null) {
  const [catalog, bots] = await Promise.all([
    settle(get('/bots/catalog')),
    settle(get('/bots', portfolioId ? { portfolioId } : {})),
  ])
  const templates = catalog.ok
    ? (Array.isArray(catalog.value) ? catalog.value : [...(catalog.value?.ruleBased ?? []), ...(catalog.value?.strategyBased ?? [])])
    : []
  const templateById = new Map(templates.map((t) => [t.id, t]))
  const rawBots = bots.ok ? asArray(bots.value) : []
  const tracked = rawBots.slice(0, ACTIVITY_BOT_LIMIT)
  const activities = await Promise.all(tracked.map((b) => loadBotActivity(b.id, { limit: 40 })))
  const activityById = new Map(tracked.map((b, i) => [b.id, activities[i]]))
  const myBots = rawBots.map((b) => {
    const template = templateById.get(b.templateId)
    return {
      ...normalizeBot(b, activityById.get(b.id) ?? null),
      rulesAvailable: Array.isArray(b.rules) || Boolean(template),
      rules: Array.isArray(b.rules) ? b.rules : Array.isArray(template?.rules) ? template.rules : [],
      templateName: template?.name ?? null,
      fillCount: (activityById.get(b.id)?.executions ?? []).filter((x) => x.filledQuantity > 0).length,
    }
  })
  const names = new Map(myBots.map((b) => [b.id, b.name]))
  const decisions = tracked
    .flatMap((b, i) => activities[i].timeline.map((item) => ({ ...item, botId: b.id, botName: names.get(b.id), researchBot: isResearchBot(b.config) })))
    .sort((a, b) => new Date(b.at ?? 0) - new Date(a.at ?? 0))

  return { myBots, myBotsError: bots.ok ? null : 'Your bots couldn’t be loaded.', decisions }
}

/** Site-wide results from actual bot fills plus research evidence for one template; null when unavailable. */
export async function loadPlatformResults(templateId) {
  const rows = asArray(await get('/strategies/platform'))
  const row = rows.find((p) => p.id === templateId)
  return row ? { results: normalizeResults(row.results), research: row.research ?? null } : null
}
