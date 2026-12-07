import { plainEvaluation } from '../fleet/plainStatus.js'
import { executionSession, publicPaperInstruction } from '../botAccountingService.js'
/**
 * Unified Public Profile & Owner Publishing Read/Write Service
 *
 * Supports all three public participant identities:
 * - platform_personality (TradeLoom AI personalities)
 * - member (Human community members)
 * - agent (User-owned showcased AI agents)
 *
 * Truth & isolation guarantees:
 * - Never fabricates performance, curves, or research findings.
 * - Recorded simulated performance only reads verified internal_sim portfolios owned by the profile
 *   owner, reusing buildRecordedPerformance, historyStateOf, summarizeActivity, and DISCLOSURE.
 * - Brokerage portfolios (alpaca_paper / alpaca_live) and private ResearchPartner state are never exposed.
 * - Relationship capabilities (follow, converse, sync, customize, publish) are reported independently.
 * - A platform personality shows its canonical bot, not other bots sharing that portfolio.
 */
import prisma from '../../loaders/prisma.js'
import { engineClient } from '../../clients/engine.js'
import { isBrokerFill } from '../botAccountingService.js'
import { readEmergencyStop } from '../emergencyStopService.js'
import {
  normalizePortfolioEnvironment,
  PORTFOLIO_ENVIRONMENTS
} from '../accountDomainService.js'
import { projectPublishedResearch } from './profileDomain.js'
import { describeRuntimeSchedule } from './personalitySchedule.js'
import { participationPreview, receivedPaperActivity, sharedPaperActivity } from './broadcastView.js'
import { canonicalProfileHandle, getPersonalityByHandle, personalityStarter } from './personalityRoster.js'
import { getResearchCounts } from '../researchLedger/outlook.js'
import { methodologyView } from '../researchLedger/methodologies.js'
import {
  buildRecordedPerformance,
  DISCLOSURE,
  firstSessionOnOrAfter,
  historyStateOf,
  RESULT_TYPE,
  summarizeActivity
} from '../platformResultsService.js'
import { lookupHandle } from './profileDomain.js'
import { publicSlug } from './publicSlug.js'
import { CANONICAL_PLATFORM_BOT_IDS } from './platformPersonalities.js'
import { CommunityNotFoundError, CommunityValidationError } from './errors.js'

const BENCHMARK = 'SPY'
const DEFAULT_STARTING_CAPITAL = 10_000
const round2 = n => Math.round(n * 100) / 100
const fillSession = executionSession

const WEEKDAY_LABELS = {
  MON: 'Monday',
  TUE: 'Tuesday',
  WED: 'Wednesday',
  THU: 'Thursday',
  FRI: 'Friday'
}

const WINDOW_LABELS = {
  pre_open: 'Pre-open',
  market_open: 'Market open',
  intraday: 'Intraday',
  post_close: 'After close'
}

export function formatSlotCadenceLabel(cadence) {
  if (!cadence || typeof cadence !== 'object') return 'Scheduled'
  const win = WINDOW_LABELS[cadence.windowEt] ?? ''
  switch (cadence.kind) {
    case 'every_session':
      return win ? `Daily · ${win}` : 'Daily'
    case 'weekly_day': {
      const day = WEEKDAY_LABELS[cadence.weekday] ?? cadence.weekday ?? 'Weekly'
      return win ? `${day} · ${win}` : day
    }
    case 'monthly_session': {
      const ord = cadence.sessionOrdinal ?? 1
      return `Monthly (session ${ord})${win ? ` · ${win}` : ''}`
    }
    case 'intraday_continuous':
      return 'Continuous market hours'
    default:
      return 'Scheduled'
  }
}

export function describeSlotTarget(target) {
  if (!target || typeof target !== 'object') return { kind: 'unknown', label: 'Referenced component' }
  switch (target.refType) {
    case 'bot_template':
      return {
        kind: 'bot_template',
        templateId: target.templateId,
        tickers: target.parameterOverrides?.tickers ?? null,
        label: `Rule template · ${target.templateId}`
      }
    case 'ai_bot_definition':
      return {
        kind: 'ai_bot_definition',
        definitionId: target.definitionId,
        definitionVersion: target.definitionVersion,
        label: `AI definition · ${target.definitionId}@${target.definitionVersion}`
      }
    case 'research_partner_mandate':
      return {
        kind: 'published_agent_snapshot',
        taskKind: target.taskKind,
        label: `Published agent · ${String(target.taskKind ?? 'research').replace(/_/g, ' ')}`
      }
    case 'research_paper_strategy':
      return {
        kind: 'research_paper_strategy',
        strategyId: target.strategyId,
        version: target.version,
        label: `Paper strategy · v${target.version}`
      }
    default:
      return { kind: target.refType ?? 'unknown', label: 'Referenced component' }
  }
}

export function buildRelationshipCapabilities({ profile, viewerUserId = null, hasEducationalSchedule = false }) {
  const isOwner = Boolean(viewerUserId && profile.ownerUserId === viewerUserId)
  const isPublic = profile.visibility === 'public' && profile.status === 'active'
  const canImportResearch = Boolean(viewerUserId) && isPublic && hasEducationalSchedule
  return {
    follow: {
      available: isPublic && !isOwner,
      requiresAuth: !viewerUserId,
      reason: isOwner ? 'own_profile' : !isPublic ? 'profile_private' : null
    },
    converse: {
      available: Boolean(viewerUserId) && isPublic && !isOwner && Boolean(profile.publishedAgentSnapshotId),
      requiresAuth: !viewerUserId,
      reason: !viewerUserId ? 'sign_in_required'
        : isOwner ? 'own_profile'
        : !isPublic ? 'profile_private'
        : profile.publishedAgentSnapshotId ? null
        : 'missing_published_snapshot',
      note: 'A private question stays with you. It does not change this profile or place an order.'
    },
    sync: {
      available: canImportResearch,
      requiresAuth: !viewerUserId,
      reason: !viewerUserId ? 'sign_in_required' : !isPublic ? 'profile_private' : hasEducationalSchedule ? null : 'no_educational_schedule',
      note: 'Import uses your agent and your approval. It does not change the published schedule or place an order.'
    },
    customize: {
      available: canImportResearch,
      requiresAuth: !viewerUserId,
      reason: !viewerUserId ? 'sign_in_required' : !isPublic ? 'profile_private' : hasEducationalSchedule ? null : 'no_educational_schedule',
      note: 'Customization changes your imported copy. The published schedule stays as it was.'
    },
    publish: {
      available: isOwner,
      ownerOnly: true,
      reason: isOwner ? null : 'owner_only'
    },
    clone: {
      available: false,
      reason: 'sync_keeps_a_separate_paper_simulation',
      paperOnly: true,
      executesAutomatically: false,
      replicatesTrades: false
    }
  }
}

async function loadCloses(engine, symbols, start, end) {
  const closes = new Map()
  await Promise.all(symbols.map(async sym => {
    const res = await engine.getDailyBars(sym, start, end).catch(() => null)
    closes.set(sym, new Map((res?.bars ?? []).map(b => [b[0], Number(b[4])])))
  }))
  return closes
}

async function resolveStartingCapital(portfolio, bots, prismaClient) {
  if (prismaClient.portfolioCashEntry?.findFirst) {
    const funding = await prismaClient.portfolioCashEntry.findFirst({
      where: { portfolioId: portfolio.id, entryType: 'initial_funding' },
      orderBy: { effectiveAt: 'asc' }
    }).catch(() => null)
    if (funding && Number(funding.amountDecimal) > 0) {
      return Number(funding.amountDecimal)
    }
  }
  const botAllocSum = bots.reduce((sum, b) => {
    const a = Number(b.config?.allocatedAmount)
    return Number.isFinite(a) && a > 0 ? sum + a : sum
  }, 0)
  if (botAllocSum > 0) return botAllocSum
  const cash = Number(portfolio.cashBalance)
  return Number.isFinite(cash) && cash > 0 ? cash : DEFAULT_STARTING_CAPITAL
}

async function computeProfileSimulation(profile, { prismaClient, engine, today }) {
  const analyst = profile.profileKind === 'platform_personality' ? getPersonalityByHandle(profile.handle) : null
  const isAnalyst = Boolean(analyst && analyst.handle === String(profile.handle || '').toLowerCase())

  let portfolio = profile.featuredPortfolioId
    ? await prismaClient.portfolio.findUnique({ where: { id: profile.featuredPortfolioId } })
    : null
  let ownerUserId = profile.ownerUserId
  let overrideBot = null

  if (isAnalyst && (!portfolio || portfolio.userId !== ownerUserId || normalizePortfolioEnvironment(portfolio) !== PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM)) {
    portfolio = null
  }

  // If an AI analyst profile's featuredPortfolioId points to a legacy rule-based portfolio (or has no AI bot),
  // resolve only the analyst's canonical AI bot and its own internal_sim portfolio—never a rule-based bot.
  if (isAnalyst && typeof prismaClient.bot?.findUnique === 'function') {
    const featuredBots = portfolio
      ? await prismaClient.bot.findMany({
          where: { portfolioId: portfolio.id, userId: ownerUserId, deletedAt: null },
          select: { id: true, botType: true }
        })
      : []
    const hasStrategyBot = featuredBots.some(b => b.botType !== 'rule_based')
    if (!hasStrategyBot) {
      const aiBot = await prismaClient.bot.findUnique({
        where: { id: analyst.botId },
        include: {
          portfolio: true,
          rules: { where: { enabled: true }, orderBy: { createdAt: 'asc' } },
          template: { select: { id: true, name: true, description: true, botType: true } }
        }
      }).catch(() => null)
      if (!aiBot || aiBot.deletedAt || aiBot.botType === 'rule_based' || normalizePortfolioEnvironment(aiBot.portfolio) !== PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM) {
        return { simulation: null, bots: [], activity: [] }
      }
      overrideBot = aiBot
      portfolio = aiBot.portfolio
      ownerUserId = aiBot.userId
    }
  }

  if (!portfolio) {
    return { simulation: null, bots: [], activity: [] }
  }
  // Strictly enforce owner match and internal_sim environment: never expose brokerage accounts.
  if (
    portfolio.userId !== ownerUserId ||
    normalizePortfolioEnvironment(portfolio) !== PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM
  ) {
    return { simulation: null, bots: [], activity: [] }
  }

  const [owner, bots, rawExecutions, rawEvents, rawEvaluations] = await Promise.all([
    prismaClient.user.findUnique({
      where: { id: ownerUserId },
      select: { riskSettings: true }
    }),
    overrideBot
      ? Promise.resolve([overrideBot])
      : prismaClient.bot.findMany({
          where: { portfolioId: portfolio.id, userId: ownerUserId, deletedAt: null },
          include: {
            rules: { where: { enabled: true }, orderBy: { createdAt: 'asc' } },
            template: { select: { id: true, name: true, description: true, botType: true } }
          },
          orderBy: { createdAt: 'asc' }
        }),
    prismaClient.execution.findMany({
      where: { portfolioId: portfolio.id, userId: ownerUserId },
      orderBy: [{ filledAt: 'asc' }, { createdAt: 'asc' }]
    }),
    prismaClient.botEvent.findMany({
      where: { portfolioId: portfolio.id },
      orderBy: { createdAt: 'desc' },
      take: 400,
      select: { botId: true, type: true, detail: true, metadata: true, createdAt: true }
    }),
    typeof prismaClient.botEvaluation?.findMany === 'function'
      ? prismaClient.botEvaluation.findMany({
          where: { portfolioId: portfolio.id },
          orderBy: { evaluatedAt: 'desc' },
          take: 25,
          select: { id: true, botId: true, session: true, evaluationKind: true, outcome: true, reasonCode: true, humanSummary: true, symbolsEvaluated: true, evaluatedAt: true }
        }).catch(() => [])
      : []
  ])

  const eligibleBots = isAnalyst ? bots.filter(bot => bot.botType !== 'rule_based') : bots
  const canonical = eligibleBots.filter(bot => CANONICAL_PLATFORM_BOT_IDS.has(bot.id))
  const shown = profile.profileKind === 'platform_personality' && canonical.length ? canonical : eligibleBots
  const shownIds = new Set(shown.map(bot => bot.id))
  const scopedExecutions = profile.profileKind === 'platform_personality'
    ? rawExecutions.filter(fill => shownIds.has(fill.botId))
    : rawExecutions
  const scopedEvents = profile.profileKind === 'platform_personality'
    ? rawEvents.filter(event => shownIds.has(event.botId))
    : rawEvents
  const recentEvaluations = (profile.profileKind === 'platform_personality'
    ? rawEvaluations.filter(ev => shownIds.has(ev.botId))
    : rawEvaluations
  ).slice(0, 12).map(ev => ({
    id: ev.id,
    session: ev.session,
    evaluationKind: ev.evaluationKind,
    outcome: ev.outcome,
    reasonCode: ev.reasonCode ?? null,
    humanSummary: plainEvaluation(ev),
    symbolsEvaluated: Array.isArray(ev.symbolsEvaluated) ? ev.symbolsEvaluated : [],
    evaluatedAt: ev.evaluatedAt
  }))
  const latestEvaluation = recentEvaluations[0] ?? null
  const fills = scopedExecutions.filter(f => f.status === 'filled' && isBrokerFill(f) && f.sourceType !== 'AI_REPLAY')
  const startingCapital = await resolveStartingCapital(portfolio, shown, prismaClient)
  const earliestDate = shown.length
    ? new Date(Math.min(new Date(portfolio.createdAt).getTime(), ...shown.map(b => new Date(b.createdAt).getTime())))
    : new Date(portfolio.createdAt)
  const startSession = firstSessionOnOrAfter(earliestDate.toISOString())
  const symbols = [...new Set([BENCHMARK, ...fills.map(f => String(f.ticker).toUpperCase())])]
  const closes = await loadCloses(engine, symbols, startSession, today)
  const sessions = [...(closes.get(BENCHMARK)?.keys() ?? [])].filter(s => s >= startSession).sort()
  const perf = buildRecordedPerformance({ startingCapital, sessions, fills, closes })
  const stop = readEmergencyStop(owner?.riskSettings)
  const anyEnabled = shown.some(b => b.enabled)
  const lastFill = fills.at(-1) ?? null
  const lastEvalEvent = scopedEvents.find(e => !['bot_paused', 'bot_resumed', 'bot_stopped'].includes(e.type)) ?? null
  const activity = summarizeActivity(scopedEvents, 25)

  const fillCountByBot = new Map()
  const lastFillByBot = new Map()
  for (const f of fills) {
    if (f.botId) {
      fillCountByBot.set(f.botId, (fillCountByBot.get(f.botId) ?? 0) + 1)
      lastFillByBot.set(f.botId, f)
    }
  }
  const latestEvalByBot = new Map()
  for (const ev of rawEvaluations) {
    if (ev.botId && shownIds.has(ev.botId) && !latestEvalByBot.has(ev.botId)) {
      latestEvalByBot.set(ev.botId, {
        id: ev.id,
        session: ev.session,
        evaluationKind: ev.evaluationKind,
        outcome: ev.outcome,
        reasonCode: ev.reasonCode ?? null,
        humanSummary: plainEvaluation(ev),
        evaluatedAt: ev.evaluatedAt
      })
    }
  }

  const sanitizedBots = shown.map(b => {
    const botEval = latestEvalByBot.get(b.id) ?? null
    const botFill = lastFillByBot.get(b.id) ?? null
    return {
      id: b.id,
      name: b.name,
      templateId: b.templateId ?? null,
      templateName: b.template?.name ?? null,
      botType: b.botType,
      status: stop.active ? 'stopped' : b.enabled ? 'running' : 'paused',
      latestEvaluation: botEval,
      lastEvaluationAt: botEval?.evaluatedAt ?? null,
      lastTransactionAt: botFill?.filledAt ?? null,
      symbols: Array.isArray(b.config?.tickers)
        ? b.config.tickers
        : Array.isArray(b.config?.universe?.symbols)
          ? b.config.universe.symbols
          : [],
      allocatedCapital: Number(b.config?.allocatedAmount) > 0 ? Number(b.config.allocatedAmount) : null,
      fillCount: fillCountByBot.get(b.id) ?? 0,
      slug: publicSlug(b.name, 'program'),
      rules: (b.rules ?? []).map(r => ({ id: r.id, name: r.name, type: r.type })),
      startedAt: b.createdAt
    }
  })

  const simulation = {
    name: profile.displayName,
    resultType: RESULT_TYPE,
    environment: PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM,
    status: stop.active ? 'stopped' : anyEnabled ? 'running' : bots.length ? 'paused' : 'running',
    startedAt: earliestDate,
    startSession,
    asOf: perf.asOf,
    sessionsTracked: sessions.length,
    historyState: historyStateOf({ fillCount: perf.fillCount, sessionsTracked: sessions.length }),
    startingCapital,
    equity: perf.equity,
    cash: perf.cash,
    returnPct: perf.returnPct,
    benchmark: perf.benchmark,
    realizedPnl: perf.realizedPnl,
    unrealizedPnl: perf.unrealizedPnl,
    maxDrawdownPct: perf.maxDrawdownPct,
    winRate: perf.winRate,
    closedTrades: perf.closedTrades,
    transactionCount: perf.fillCount,
    openPositions: perf.positions.length,
    lastTransactionAt: lastFill?.filledAt ?? null,
    lastEvaluationAt: Math.max(
      lastEvalEvent?.createdAt ? new Date(lastEvalEvent.createdAt).getTime() : 0,
      latestEvaluation?.evaluatedAt ? new Date(latestEvaluation.evaluatedAt).getTime() : 0
    ) > 0
      ? (new Date(latestEvaluation?.evaluatedAt ?? 0).getTime() >= new Date(lastEvalEvent?.createdAt ?? 0).getTime()
          ? latestEvaluation.evaluatedAt
          : lastEvalEvent.createdAt)
      : null,
    latestEvaluation,
    recentEvaluations,
    positions: perf.positions,
    instructions: scopedExecutions.filter(row => row.status !== 'filled' && row.simulationContractVersion === 1).reverse().slice(0, 50).map(publicPaperInstruction),
    transactions: [...fills].reverse().map(f => ({
      id: f.id,
      session: fillSession(f),
      filledAt: f.filledAt,
      symbol: String(f.ticker).toUpperCase(),
      side: String(f.direction).toLowerCase(),
      quantity: Number(f.filledQuantity),
      price: round2(Number(f.filledPrice)),
      value: round2(Number(f.filledQuantity) * Number(f.filledPrice)),
      fees: round2(Number(f.fees ?? 0) + Number(f.commission ?? 0)),
      realizedPnl: String(f.direction).toLowerCase() === 'sell' ? round2(perf.perExecutionPnl.get(f.id) ?? 0) : null
    })),
    curve: perf.curve,
    fees: perf.fees,
    activity,
    disclosure: profile.profileKind === 'platform_personality'
      ? DISCLOSURE
      : 'Simulated paper trading, including losses. Fills are simulated at Alpha Engine daily prices; no real money or investor accounts are involved. Past results do not predict future results.'
  }

  return { simulation, bots: sanitizedBots, activity, latestEvaluation, recentEvaluations }
}

function serializePublication(pub) {
  const payload = pub.publicPayload && typeof pub.publicPayload === 'object' ? pub.publicPayload : {}
  const projected = projectPublishedResearch(payload)
  return {
    id: pub.id,
    sessionDate: pub.sessionDate,
    slotKey: pub.slotKey ?? null,
    sourceKind: pub.sourceKind,
    headline: pub.headline,
    summary: pub.summary,
    findings: Array.isArray(payload.findings) ? payload.findings : [],
    conclusions: Array.isArray(payload.conclusions) ? payload.conclusions : projected.conclusions,
    hypothesisRevisions: Array.isArray(payload.hypothesisRevisions) ? payload.hypothesisRevisions : projected.hypothesisRevisions,
    outcomes: Array.isArray(payload.outcomes) ? payload.outcomes : projected.outcomes,
    citedEvidenceRefs: Array.isArray(payload.citedEvidenceRefs) ? payload.citedEvidenceRefs : [],
    definitionId: payload.definitionId ?? null,
    definitionVersion: payload.definitionVersion ?? null,
    publishedAt: pub.publishedAt
  }
}

function serializeSchedule(pkg, version) {
  const manifest = version?.manifest && typeof version.manifest === 'object' ? version.manifest : { slots: [] }
  const slots = Array.isArray(manifest.slots) ? manifest.slots : []
  return {
    id: pkg.id,
    slug: pkg.slug,
    title: pkg.title,
    summary: pkg.summary,
    visibility: pkg.visibility,
    currentVersion: pkg.currentVersion,
    latestVersionId: pkg.latestVersionId,
    recommendedCapital: manifest.recommendedCapital ?? null,
    updatedAt: pkg.updatedAt,
    slots: slots.map(slot => ({
      slotKey: slot.slotKey,
      title: slot.title,
      description: slot.description ?? null,
      category: slot.category,
      cadence: slot.cadence,
      cadenceLabel: formatSlotCadenceLabel(slot.cadence),
      allocationWeightBps: slot.allocationWeightBps ?? null,
      target: describeSlotTarget(slot.target)
    }))
  }
}

export async function listFollowedProfiles(userId, { prismaClient = prisma } = {}) {
  const follows = await prismaClient.profileFollow.findMany({
    where: { followerUserId: userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
    select: { profileId: true }
  })
  if (!follows.length) return { profiles: [] }
  const listed = await listPublicProfileDirectory({
    ids: follows.map(row => row.profileId),
    limit: follows.length,
    prismaClient
  })
  const order = new Map(follows.map((row, index) => [row.profileId, index]))
  listed.profiles.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  return listed
}

const TICKER_TOKEN = /^[A-Z]{1,5}$/

function shortScheduleCadence(cadence) {
  if (!cadence || typeof cadence !== 'object') return null
  const win = WINDOW_LABELS[cadence.windowEt] ?? ''
  switch (cadence.kind) {
    case 'every_session':
      return { label: 'Daily', detail: win ? `${win} · Research` : 'Research schedule' }
    case 'weekly_day': {
      const day = WEEKDAY_LABELS[cadence.weekday] ?? cadence.weekday ?? 'Weekly'
      return { label: 'Weekly', detail: win ? `${day} · ${win}` : day }
    }
    case 'monthly_session':
      return { label: 'Monthly', detail: win ? `${win} · Research` : 'Research schedule' }
    case 'intraday_continuous':
      return { label: 'Market hours', detail: 'Research schedule' }
    default:
      return { label: 'Scheduled', detail: 'Research schedule' }
  }
}

function summarizeBotsCadence(bots) {
  if (!Array.isArray(bots) || !bots.length) return null
  if (bots.some(b => b.botType === 'strategy_based')) {
    return { label: 'Daily', detail: 'Open & after close' }
  }
  if (bots.some(b => b.templateId === 'tmpl_spy_trend_filter')) {
    return { label: 'Daily', detail: 'Evaluated at close' }
  }
  return { label: 'Market hours', detail: 'Evaluated intraday' }
}

function computeOpenSymbolsFromFills(fills) {
  const net = new Map()
  for (const f of fills) {
    const sym = String(f.ticker || '').trim().toUpperCase()
    if (!sym) continue
    const qty = Number(f.filledQuantity ?? f.quantity ?? 0)
    if (!(qty > 0)) continue
    const delta = String(f.direction).toLowerCase() === 'sell' ? -qty : qty
    net.set(sym, (net.get(sym) ?? 0) + delta)
  }
  return [...net.entries()].filter(([, qty]) => qty > 1e-9).map(([sym]) => sym)
}

function collectBotSymbols(bots) {
  const out = []
  for (const b of bots) {
    const list = Array.isArray(b.config?.tickers)
      ? b.config.tickers
      : Array.isArray(b.config?.universe?.symbols)
        ? b.config.universe.symbols
        : []
    for (const sym of list) {
      const clean = String(sym || '').trim().toUpperCase()
      if (clean && !out.includes(clean)) out.push(clean)
    }
  }
  return out
}

function scheduleCapitalFromVersion(version) {
  if (!version) return null
  const micros = Number(version.defaultCapitalMicros)
  if (Number.isFinite(micros) && micros > 0) return Math.round(micros / 1_000_000)
  const rec = Number(version.manifest?.recommendedCapital)
  return Number.isFinite(rec) && rec > 0 ? rec : null
}

function scheduleCadenceFromVersion(version) {
  const slots = Array.isArray(version?.manifest?.slots) ? version.manifest.slots : []
  if (!slots.length) return null
  return shortScheduleCadence(slots[0].cadence)
}

function latestTimestamp(items, getDate) {
  let bestMs = -1
  let best = null
  for (const item of items) {
    const val = getDate(item)
    if (!val) continue
    const ms = new Date(val).getTime()
    if (Number.isFinite(ms) && ms > bestMs) {
      bestMs = ms
      best = val
    }
  }
  return best
}

async function loadDirectoryMetadata(profiles, prismaClient) {
  const profileIds = profiles.map(p => p.id)
  const canBatch = typeof prismaClient.profileFollow?.groupBy === 'function'

  if (canBatch) {
    const [followGroups, publicSchedules, publications] = await Promise.all([
      prismaClient.profileFollow.groupBy({
        by: ['profileId'],
        where: { profileId: { in: profileIds } },
        _count: { _all: true }
      }),
      typeof prismaClient.schedulePackage?.findMany === 'function'
        ? prismaClient.schedulePackage.findMany({
            where: { profileId: { in: profileIds }, visibility: 'public', status: 'active' },
            orderBy: { updatedAt: 'desc' },
            select: { id: true, profileId: true, latestVersionId: true, updatedAt: true }
          })
        : [],
      typeof prismaClient.publicResearchPublication?.findMany === 'function'
        ? prismaClient.publicResearchPublication.findMany({
            where: { profileId: { in: profileIds } },
            orderBy: [{ sessionDate: 'desc' }, { publishedAt: 'desc' }],
            select: { id: true, profileId: true, sessionDate: true, headline: true, publishedAt: true }
          })
        : []
    ])

    const versionIds = [...new Set(publicSchedules.map(s => s.latestVersionId).filter(Boolean))]
    const versions = versionIds.length && typeof prismaClient.scheduleVersion?.findMany === 'function'
      ? await prismaClient.scheduleVersion.findMany({
          where: { id: { in: versionIds } },
          select: { id: true, defaultCapitalMicros: true, manifest: true }
        })
      : []
    const versionById = new Map(versions.map(v => [v.id, v]))

    const followerCountById = new Map(followGroups.map(g => [g.profileId, g._count?._all ?? 0]))
    const schedulesByProfile = new Map()
    for (const s of publicSchedules) {
      const list = schedulesByProfile.get(s.profileId) ?? []
      list.push(s)
      schedulesByProfile.set(s.profileId, list)
    }
    const pubsByProfile = new Map()
    for (const pub of publications) {
      const list = pubsByProfile.get(pub.profileId) ?? []
      list.push(pub)
      pubsByProfile.set(pub.profileId, list)
    }

    return new Map(profiles.map(profile => {
      const scheds = schedulesByProfile.get(profile.id) ?? []
      const featured = (profile.featuredScheduleId && scheds.find(s => s.id === profile.featuredScheduleId)) || scheds[0] || null
      const featuredVersion = featured?.latestVersionId ? (versionById.get(featured.latestVersionId) ?? null) : null
      const pubs = pubsByProfile.get(profile.id) ?? []
      const latest = pubs[0]
        ? { id: pubs[0].id, sessionDate: pubs[0].sessionDate, headline: pubs[0].headline, publishedAt: pubs[0].publishedAt ?? null }
        : null
      return [profile.id, {
        followerCount: followerCountById.get(profile.id) ?? 0,
        publishedScheduleCount: scheds.length,
        defaultAllocation: scheduleCapitalFromVersion(featuredVersion),
        scheduleCadence: scheduleCadenceFromVersion(featuredVersion),
        publishedResearchCount: pubs.length,
        latestResearch: latest
      }]
    }))
  }

  const entries = await Promise.all(profiles.map(async profile => {
    const [followerCount, publishedScheduleCount, publications] = await Promise.all([
      prismaClient.profileFollow?.count ? prismaClient.profileFollow.count({ where: { profileId: profile.id } }) : 0,
      prismaClient.schedulePackage?.count
        ? prismaClient.schedulePackage.count({ where: { profileId: profile.id, visibility: 'public', status: 'active' } })
        : 0,
      prismaClient.publicResearchPublication?.findMany
        ? prismaClient.publicResearchPublication.findMany({
            where: { profileId: profile.id },
            orderBy: [{ sessionDate: 'desc' }, { publishedAt: 'desc' }],
            take: 1,
            select: { id: true, sessionDate: true, headline: true, publishedAt: true }
          })
        : []
    ])
    const totalPublications = publications.length && prismaClient.publicResearchPublication?.count
      ? await prismaClient.publicResearchPublication.count({ where: { profileId: profile.id } })
      : publications.length
    let defaultAllocation = null
    let scheduleCadence = null
    if (publishedScheduleCount > 0 && typeof prismaClient.schedulePackage?.findMany === 'function') {
      const scheds = await prismaClient.schedulePackage.findMany({
        where: { profileId: profile.id, visibility: 'public', status: 'active' },
        orderBy: { updatedAt: 'desc' },
        take: 5
      }).catch(() => [])
      const featured = (profile.featuredScheduleId && scheds.find(s => s.id === profile.featuredScheduleId)) || scheds[0] || null
      if (featured?.latestVersionId && typeof prismaClient.scheduleVersion?.findMany === 'function') {
        const versions = await prismaClient.scheduleVersion.findMany({ where: { id: { in: [featured.latestVersionId] } } }).catch(() => [])
        const ver = versions.find(v => v.id === featured.latestVersionId) ?? null
        defaultAllocation = scheduleCapitalFromVersion(ver)
        scheduleCadence = scheduleCadenceFromVersion(ver)
      }
    }
    const latest = publications[0]
      ? { id: publications[0].id, sessionDate: publications[0].sessionDate, headline: publications[0].headline, publishedAt: publications[0].publishedAt ?? null }
      : null
    return [profile.id, {
      followerCount,
      publishedScheduleCount,
      defaultAllocation,
      scheduleCadence,
      publishedResearchCount: totalPublications,
      latestResearch: latest
    }]
  }))

  return new Map(entries)
}

async function loadDirectorySimulations(profiles, prismaClient) {
  const withPortfolio = profiles.filter(p => Boolean(p.featuredPortfolioId))
  if (!withPortfolio.length) return new Map()

  const portfolioIds = [...new Set(withPortfolio.map(p => p.featuredPortfolioId))]
  const rawPortfolios = typeof prismaClient.portfolio?.findMany === 'function'
    ? await prismaClient.portfolio.findMany({ where: { id: { in: portfolioIds } } })
    : typeof prismaClient.portfolio?.findUnique === 'function'
      ? (await Promise.all(portfolioIds.map(id => prismaClient.portfolio.findUnique({ where: { id } })))).filter(Boolean)
      : []

  const portfolioById = new Map(rawPortfolios.map(p => [p.id, p]))
  const verifiedByProfileId = new Map()
  for (const profile of withPortfolio) {
    const portfolio = portfolioById.get(profile.featuredPortfolioId)
    // Strictly enforce owner match and internal_sim environment: never expose brokerage accounts.
    if (
      portfolio &&
      portfolio.userId === profile.ownerUserId &&
      normalizePortfolioEnvironment(portfolio) === PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM
    ) {
      verifiedByProfileId.set(profile.id, portfolio)
    }
  }

  const validPortfolioIds = [...new Set([...verifiedByProfileId.values()].map(p => p.id))]
  if (!validPortfolioIds.length) return new Map()

  const canBatch = typeof prismaClient.profileFollow?.groupBy === 'function'
  let botsByPortfolio = new Map()
  let fundingByPortfolio = new Map()
  let execsByPortfolio = new Map()
  let eventsByPortfolio = new Map()
  let evalsByPortfolio = new Map()

  const evalRows = typeof prismaClient.botEvaluation?.findMany === 'function'
    ? await prismaClient.botEvaluation.findMany({
        where: { portfolioId: { in: validPortfolioIds } },
        orderBy: { evaluatedAt: 'desc' },
        take: 200,
        select: { id: true, botId: true, portfolioId: true, session: true, evaluationKind: true, outcome: true, reasonCode: true, humanSummary: true, symbolsEvaluated: true, evaluatedAt: true }
      }).catch(() => [])
    : []
  for (const ev of evalRows) {
    const list = evalsByPortfolio.get(ev.portfolioId) ?? []
    list.push(ev)
    evalsByPortfolio.set(ev.portfolioId, list)
  }

  if (canBatch) {
    const [bots, cashEntries, executions, eventGroups] = await Promise.all([
      typeof prismaClient.bot?.findMany === 'function'
        ? prismaClient.bot.findMany({
            where: { portfolioId: { in: validPortfolioIds }, deletedAt: null },
            orderBy: { createdAt: 'asc' },
            select: { id: true, userId: true, portfolioId: true, templateId: true, botType: true, name: true, enabled: true, config: true, createdAt: true }
          })
        : [],
      typeof prismaClient.portfolioCashEntry?.findMany === 'function'
        ? prismaClient.portfolioCashEntry.findMany({
            where: { portfolioId: { in: validPortfolioIds }, entryType: 'initial_funding' },
            orderBy: { effectiveAt: 'asc' },
            select: { portfolioId: true, amountDecimal: true }
          })
        : [],
      typeof prismaClient.execution?.findMany === 'function'
        ? prismaClient.execution.findMany({
            where: { portfolioId: { in: validPortfolioIds }, status: 'filled' },
            orderBy: [{ filledAt: 'asc' }, { createdAt: 'asc' }],
            select: { id: true, userId: true, portfolioId: true, botId: true, ticker: true, direction: true, filledQuantity: true, filledPrice: true, sourceType: true, filledAt: true, createdAt: true, simSession: true }
          })
        : [],
      typeof prismaClient.botEvent?.groupBy === 'function'
        ? prismaClient.botEvent.groupBy({
            by: ['portfolioId', 'botId'],
            where: { portfolioId: { in: validPortfolioIds }, type: { notIn: ['bot_paused', 'bot_resumed', 'bot_stopped'] } },
            _max: { createdAt: true }
          })
        : typeof prismaClient.botEvent?.findMany === 'function'
          ? prismaClient.botEvent.findMany({
              where: { portfolioId: { in: validPortfolioIds }, type: { notIn: ['bot_paused', 'bot_resumed', 'bot_stopped'] } },
              orderBy: { createdAt: 'desc' },
              take: 500,
              select: { portfolioId: true, botId: true, createdAt: true }
            })
          : []
    ])

    for (const b of bots) {
      const list = botsByPortfolio.get(b.portfolioId) ?? []
      list.push(b)
      botsByPortfolio.set(b.portfolioId, list)
    }
    for (const entry of cashEntries) {
      if (!fundingByPortfolio.has(entry.portfolioId) && Number(entry.amountDecimal) > 0) {
        fundingByPortfolio.set(entry.portfolioId, Number(entry.amountDecimal))
      }
    }
    for (const ex of executions) {
      const list = execsByPortfolio.get(ex.portfolioId) ?? []
      list.push(ex)
      execsByPortfolio.set(ex.portfolioId, list)
    }
    for (const row of eventGroups) {
      const createdAt = row._max ? row._max.createdAt : row.createdAt
      if (!createdAt) continue
      const list = eventsByPortfolio.get(row.portfolioId) ?? []
      list.push({ botId: row.botId, createdAt })
      eventsByPortfolio.set(row.portfolioId, list)
    }
  } else {
    await Promise.all([...verifiedByProfileId.values()].map(async portfolio => {
      const [bots, funding, executions, events] = await Promise.all([
        typeof prismaClient.bot?.findMany === 'function'
          ? prismaClient.bot.findMany({ where: { portfolioId: portfolio.id, userId: portfolio.userId, deletedAt: null }, orderBy: { createdAt: 'asc' } })
          : [],
        typeof prismaClient.portfolioCashEntry?.findFirst === 'function'
          ? prismaClient.portfolioCashEntry.findFirst({ where: { portfolioId: portfolio.id, entryType: 'initial_funding' }, orderBy: { effectiveAt: 'asc' } }).catch(() => null)
          : null,
        typeof prismaClient.execution?.findMany === 'function'
          ? prismaClient.execution.findMany({ where: { portfolioId: portfolio.id, userId: portfolio.userId, status: 'filled' }, orderBy: [{ filledAt: 'asc' }, { createdAt: 'asc' }] })
          : [],
        typeof prismaClient.botEvent?.findMany === 'function'
          ? prismaClient.botEvent.findMany({ where: { portfolioId: portfolio.id }, orderBy: { createdAt: 'desc' }, take: 50, select: { botId: true, type: true, createdAt: true } })
          : []
      ])
      botsByPortfolio.set(portfolio.id, bots)
      if (funding && Number(funding.amountDecimal) > 0) fundingByPortfolio.set(portfolio.id, Number(funding.amountDecimal))
      execsByPortfolio.set(portfolio.id, executions)
      eventsByPortfolio.set(
        portfolio.id,
        events.filter(e => !['bot_paused', 'bot_resumed', 'bot_stopped'].includes(e.type))
      )
    }))
  }

  const summaries = new Map()
  for (const profile of withPortfolio) {
    const portfolio = verifiedByProfileId.get(profile.id)
    if (!portfolio) continue
    const portfolioBots = (botsByPortfolio.get(portfolio.id) ?? []).filter(b => b.userId === profile.ownerUserId)
    const canonical = portfolioBots.filter(b => CANONICAL_PLATFORM_BOT_IDS.has(b.id))
    const shown = profile.profileKind === 'platform_personality' && canonical.length ? canonical : portfolioBots
    const shownIds = new Set(shown.map(b => b.id))

    const rawExecs = (execsByPortfolio.get(portfolio.id) ?? []).filter(f => f.userId === profile.ownerUserId)
    const scopedExecs = profile.profileKind === 'platform_personality'
      ? rawExecs.filter(f => shownIds.has(f.botId))
      : rawExecs
    const fills = scopedExecs.filter(f => isBrokerFill(f) && f.sourceType !== 'AI_REPLAY')

    const initialFunding = fundingByPortfolio.get(portfolio.id) ?? null
    const botAllocSum = shown.reduce((sum, b) => {
      const a = Number(b.config?.allocatedAmount)
      return Number.isFinite(a) && a > 0 ? sum + a : sum
    }, 0)
    const cash = Number(portfolio.cashBalance)
    const simulatedCapital = initialFunding
      ?? (botAllocSum > 0 ? botAllocSum : (Number.isFinite(cash) && cash > 0 ? cash : DEFAULT_STARTING_CAPITAL))

    const openSymbols = computeOpenSymbolsFromFills(fills)
    const configuredSymbols = collectBotSymbols(shown)
    const filledSymbols = [...new Set(fills.map(f => String(f.ticker || '').trim().toUpperCase()).filter(Boolean))]
    const combinedSymbols = []
    for (const sym of [...openSymbols, ...configuredSymbols, ...filledSymbols]) {
      if (sym && !combinedSymbols.includes(sym)) combinedSymbols.push(sym)
    }

    const rawEvents = eventsByPortfolio.get(portfolio.id) ?? []
    const scopedEvents = profile.profileKind === 'platform_personality'
      ? rawEvents.filter(e => shownIds.has(e.botId))
      : rawEvents
    const rawEvals = evalsByPortfolio.get(portfolio.id) ?? []
    const scopedEvals = profile.profileKind === 'platform_personality'
      ? rawEvals.filter(ev => shownIds.has(ev.botId))
      : rawEvals
    const latestEv = scopedEvals[0] ?? null
    const eventAt = latestTimestamp(scopedEvents, e => e.createdAt)
    const evalAt = latestEv?.evaluatedAt ?? null
    const bestEvalAt = (evalAt && (!eventAt || new Date(evalAt) >= new Date(eventAt))) ? evalAt : eventAt

    summaries.set(profile.id, {
      simulatedCapital,
      openPositions: openSymbols.length,
      symbols: combinedSymbols,
      transactionCount: fills.length,
      cadence: summarizeBotsCadence(shown),
      lastTransactionAt: latestTimestamp(fills, f => f.filledAt || f.createdAt),
      lastEvaluationAt: bestEvalAt,
      latestEvaluation: latestEv ? {
        id: latestEv.id,
        session: latestEv.session,
        outcome: latestEv.outcome,
        reasonCode: latestEv.reasonCode ?? null,
        humanSummary: plainEvaluation(latestEv),
        evaluatedAt: latestEv.evaluatedAt
      } : null
    })
  }
  return summaries
}

function directoryResearch(profile, counts) {
  if (profile.profileKind !== 'platform_personality') return null
  const handle = canonicalProfileHandle(profile.handle)
  const m = methodologyView(handle)
  if (!m) return null
  return { methodologyName: m.name, mentalityLabel: m.mentalityLabel, horizonLabel: m.horizonLabel, counts: counts[handle] ?? null }
}

export async function listPublicProfileDirectory({
  kind = null,
  ids = null,
  limit = 50,
  prismaClient = prisma
} = {}) {
  const cleanKind = kind ? String(kind).trim() : null
  if (cleanKind && !['platform_personality', 'member', 'agent'].includes(cleanKind)) {
    throw new CommunityValidationError('Invalid profile kind filter', { field: 'kind' })
  }
  const take = Math.min(100, Math.max(1, Number(limit) || 50))

  const profiles = await prismaClient.publicProfile.findMany({
    where: {
      visibility: 'public',
      status: 'active',
      ...(ids ? { id: { in: ids } } : {}),
      ...(cleanKind ? { profileKind: cleanKind } : {})
    },
    orderBy: [{ profileKind: 'asc' }, { createdAt: 'desc' }],
    take
  })

  if (!profiles.length) return { profiles: [] }

  const agentOwnerIds = [...new Set(profiles.filter(p => p.profileKind === 'agent').map(p => p.ownerUserId))]
  const ownerMemberProfiles = agentOwnerIds.length
    ? await prismaClient.publicProfile.findMany({
        where: {
          ownerUserId: { in: agentOwnerIds },
          profileKind: 'member',
          visibility: 'public',
          status: 'active'
        },
        select: { ownerUserId: true, handle: true, displayName: true }
      })
    : []
  const operatorByOwnerId = new Map(ownerMemberProfiles.map(p => [p.ownerUserId, { handle: p.handle, displayName: p.displayName }]))

  const personalityHandles = profiles.filter(p => p.profileKind === 'platform_personality').map(p => canonicalProfileHandle(p.handle))
  const [metadataById, simById, researchCounts] = await Promise.all([
    loadDirectoryMetadata(profiles, prismaClient),
    loadDirectorySimulations(profiles, prismaClient),
    typeof prismaClient.researchLedgerEntry?.findMany === 'function' && personalityHandles.length
      ? getResearchCounts('platform_agent', personalityHandles, { prismaClient }).catch(() => ({}))
      : Promise.resolve({})
  ])

  const enriched = profiles.map(profile => {
    const meta = metadataById.get(profile.id) ?? {
      followerCount: 0,
      publishedScheduleCount: 0,
      defaultAllocation: null,
      scheduleCadence: null,
      publishedResearchCount: 0,
      latestResearch: null
    }
    const sim = simById.get(profile.id) ?? null
    const starter = personalityStarter(profile.handle)
    const starterUniverse = starter?.universe ? String(starter.universe).trim() : ''
    const starterTicker = TICKER_TOKEN.test(starterUniverse) ? starterUniverse : null
    const symbols = sim?.symbols?.length
      ? sim.symbols
      : Array.isArray(starter?.symbols) && starter.symbols.length
        ? starter.symbols
        : starterTicker
          ? [starterTicker]
          : []
    const universeLabel = !symbols.length && starterUniverse ? starterUniverse : null

    return {
      id: profile.id,
      handle: profile.handle,
      displayName: starter?.name ?? profile.displayName,
      profileKind: profile.profileKind,
      headline: starter?.personality ?? profile.headline ?? null,
      returnPct: null,
      starter: starter ? { aggressiveness: starter.aggressiveness, riskTolerance: starter.riskTolerance } : null,
      methodologyTags: starter ? [starter.methodology] : (Array.isArray(profile.methodologyTags) ? profile.methodologyTags : []),
      research: directoryResearch(profile, researchCounts),
      operatedBy: profile.profileKind === 'agent' ? (operatorByOwnerId.get(profile.ownerUserId) ?? null) : null,
      hasRecordedSimulation: Boolean(sim),
      simulatedCapital: sim ? sim.simulatedCapital : null,
      defaultAllocation: sim ? null : meta.defaultAllocation,
      symbols,
      universeLabel,
      openPositions: sim ? sim.openPositions : null,
      transactionCount: sim ? sim.transactionCount : null,
      evaluationCadence: sim?.cadence ?? meta.scheduleCadence ?? null,
      lastTransactionAt: sim?.lastTransactionAt ?? null,
      lastEvaluationAt: sim?.lastEvaluationAt ?? null,
      latestEvaluation: sim?.latestEvaluation ?? null,
      broadcasting: Boolean(profile.broadcasting),
      followerCount: meta.followerCount,
      publishedScheduleCount: meta.publishedScheduleCount,
      publishedResearchCount: meta.publishedResearchCount,
      latestResearch: meta.latestResearch,
      createdAt: profile.createdAt
    }
  })

  return { profiles: enriched }
}

export async function getPublicProfileDetail(
  rawHandle,
  { viewerUserId = null, prismaClient = prisma, engine = engineClient, now = new Date() } = {}
) {
  const handle = lookupHandle(rawHandle)
  const profile = await prismaClient.publicProfile.findUnique({ where: { handle } })
  if (!profile || profile.status !== 'active') {
    throw new CommunityNotFoundError('Profile not found')
  }
  const isOwner = Boolean(viewerUserId && profile.ownerUserId === viewerUserId)
  if (profile.visibility !== 'public' && !isOwner) {
    throw new CommunityNotFoundError('Profile not found')
  }

  const today = now.toISOString().slice(0, 10)

  const [
    followerCount,
    syncedCount,
    existingFollow,
    operatorMemberProfile,
    showcasedAgentProfiles,
    rawPublications,
    rawSchedules,
    simBundle
  ] = await Promise.all([
    prismaClient.profileFollow.count({ where: { profileId: profile.id } }),
    typeof prismaClient.personalitySync?.count === 'function'
      ? prismaClient.personalitySync.count({ where: { profileId: profile.id } })
      : Promise.resolve(0),
    viewerUserId && !isOwner
      ? prismaClient.profileFollow.findUnique({
          where: { followerUserId_profileId: { followerUserId: viewerUserId, profileId: profile.id } }
        })
      : null,
    profile.profileKind === 'agent'
      ? prismaClient.publicProfile.findFirst({
          where: {
            ownerUserId: profile.ownerUserId,
            profileKind: 'member',
            visibility: 'public',
            status: 'active'
          },
          select: { handle: true, displayName: true }
        })
      : null,
    profile.profileKind === 'member'
      ? prismaClient.publicProfile.findMany({
          where: {
            ownerUserId: profile.ownerUserId,
            profileKind: 'agent',
            visibility: 'public',
            status: 'active'
          },
          orderBy: { createdAt: 'asc' },
          select: { id: true, handle: true, displayName: true, headline: true, methodologyTags: true }
        })
      : [],
    prismaClient.publicResearchPublication.findMany({
      where: { profileId: profile.id },
      orderBy: [{ sessionDate: 'desc' }, { publishedAt: 'desc' }],
      take: 20
    }),
    prismaClient.schedulePackage.findMany({
      where: {
        profileId: profile.id,
        status: 'active',
        ...(isOwner ? {} : { visibility: 'public' })
      },
      orderBy: { updatedAt: 'desc' },
      take: 20
    }),
    computeProfileSimulation(profile, { prismaClient, engine, today })
  ])

  const versionIds = rawSchedules.map(s => s.latestVersionId).filter(Boolean)
  const versions = versionIds.length
    ? await prismaClient.scheduleVersion.findMany({ where: { id: { in: versionIds } } })
    : []
  const versionById = new Map(versions.map(v => [v.id, v]))
  const schedules = rawSchedules.map(pkg => serializeSchedule(pkg, versionById.get(pkg.latestVersionId) ?? null))
  const hasEducationalSchedule = schedules.some(pkg => pkg.slots.length > 0 && pkg.slots.every(slot => slot.category === 'research'))
  const runtimeSchedule = describeRuntimeSchedule(simBundle.bots)
  const buyList = prismaClient.buyList?.findFirst
    ? await prismaClient.buyList.findFirst({
      where: { profileId: profile.id, status: 'published', publisherKind: 'personality' },
      orderBy: { publishedAt: 'desc' }
    })
    : null
  const buyListVersion = buyList?.publishedVersionId && prismaClient.buyListVersion?.findUnique
    ? await prismaClient.buyListVersion.findUnique({ where: { id: buyList.publishedVersionId } })
    : null
  const starter = personalityStarter(profile.handle)
  const synced = viewerUserId && typeof prismaClient.personalitySync?.findUnique === 'function'
    ? await prismaClient.personalitySync.findUnique({
      where: { userId_profileId: { userId: viewerUserId, profileId: profile.id } }
    })
    : null
  const sharedActivity = simBundle.simulation ? await sharedPaperActivity(prismaClient, profile.featuredPortfolioId) : []
  const receivedActivity = viewerUserId && !isOwner
    ? await receivedPaperActivity(prismaClient, viewerUserId, profile.id)
    : []
  const participation = viewerUserId && !isOwner
    ? await participationPreview(prismaClient, viewerUserId, sharedActivity[0] ?? null)
    : null

  return {
    profile: {
      id: profile.id,
      handle: profile.handle,
      displayName: starter?.name ?? profile.displayName,
      profileKind: profile.profileKind,
      visibility: profile.visibility,
      headline: starter?.personality ?? profile.headline ?? null,
      philosophy: profile.philosophy ?? null,
      methodologyTags: starter ? [starter.methodology, ...(Array.isArray(profile.methodologyTags) ? profile.methodologyTags : [])].slice(0, 8) : (Array.isArray(profile.methodologyTags) ? profile.methodologyTags : []),
      starter,
      hasPublishedAgentSnapshot: Boolean(profile.publishedAgentSnapshotId),
      featuredScheduleId: profile.featuredScheduleId ?? null,
      hasFeaturedPortfolio: Boolean(profile.featuredPortfolioId),
      broadcasting: Boolean(profile.broadcasting),
      broadcastingSince: profile.broadcasting ? (profile.broadcastingSince ?? null) : null,
      syncedCount,
      sharedActivity,
      operatedBy: operatorMemberProfile
        ? { handle: operatorMemberProfile.handle, displayName: operatorMemberProfile.displayName }
        : null,
      showcasedAgents: showcasedAgentProfiles.map(a => ({
        id: a.id,
        handle: a.handle,
        displayName: a.displayName,
        headline: a.headline ?? null,
        methodologyTags: Array.isArray(a.methodologyTags) ? a.methodologyTags : []
      })),
      followerCount,
      revision: isOwner ? profile.revision : undefined,
      createdAt: profile.createdAt
    },
    viewerRelationship: {
      authenticated: Boolean(viewerUserId),
      isOwner,
      isFollowing: Boolean(existingFollow),
      synced: Boolean(synced)
    },
    capabilities: {
      ...buildRelationshipCapabilities({ profile, viewerUserId, hasEducationalSchedule }),
      personalitySync: {
        available: Boolean(viewerUserId) && profile.visibility === 'public' && profile.status === 'active' && profile.ownerUserId !== viewerUserId && (Boolean(profile.broadcasting) || Boolean(synced)),
        requiresAuth: !viewerUserId,
        reason: !viewerUserId ? 'sign_in_required' : isOwner ? 'own_profile' : profile.broadcasting || synced ? null : 'not_broadcasting',
        broadcasting: Boolean(profile.broadcasting),
        synced: Boolean(synced),
        paperOnly: true,
        followsSourceSimulation: true,
        copiesSourceQuantity: false,
        executesAutomatically: true
      }
    },
    runtimeSchedule,
    publishedResearch: rawPublications.map(serializePublication),
    schedules,
    buyList: buyListVersion ? {
      id: buyList.id,
      name: buyListVersion.name || buyList.name,
      description: buyListVersion.description || buyList.description,
      listKind: buyListVersion.listKind || buyList.listKind || 'buy',
      sourceKind: buyListVersion.sourceKind,
      snapshotAt: buyListVersion.snapshotAt,
      publishedAt: buyList.publishedAt,
      slug: buyList.slug || publicSlug(buyListVersion.name || buyList.name, 'list'),
      total: Number(buyListVersion.totalValueMicros) / 1_000_000,
      lines: (buyListVersion.lines || []).map(line => ({
        symbol: line.symbol,
        side: line.side === 'sell' ? 'sell' : 'buy',
        amount: Number(line.allocationMicros) / 1_000_000
      }))
    } : null,
    simulation: simBundle.simulation,
    bots: simBundle.bots,
    activity: simBundle.activity,
    latestEvaluation: simBundle.latestEvaluation ?? null,
    recentEvaluations: simBundle.recentEvaluations ?? [],
    participation,
    receivedActivity
  }
}

export async function getOwnerPublishingWorkspace(userId, { prismaClient = prisma } = {}) {
  const [profiles, defaultPaper, partners, templates] = await Promise.all([
    prismaClient.publicProfile.findMany({
      where: { ownerUserId: userId, status: 'active' },
      orderBy: { createdAt: 'asc' }
    }),
    prismaClient.defaultPaperPortfolio.findUnique({
      where: { userId },
      include: { portfolio: true }
    }),
    prismaClient.researchPartner.findMany({
      where: { userId, status: { not: 'archived' } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, name: true, status: true, currentMandateVersion: true }
    }),
    prismaClient.botTemplate.findMany({
      orderBy: { id: 'asc' },
      select: { id: true, name: true, description: true, botType: true }
    })
  ])

  const partnerIds = partners.map(p => p.id)
  const completedSessions = partnerIds.length
    ? await prismaClient.researchSession.findMany({
        where: { partnerId: { in: partnerIds }, status: 'completed' },
        orderBy: { completedAt: 'desc' },
        take: 25,
        select: { id: true, partnerId: true, mandateVersion: true, question: true, report: true, completedAt: true }
      })
    : []

  const simPortfolio = defaultPaper?.portfolio &&
    normalizePortfolioEnvironment(defaultPaper.portfolio) === PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM
    ? {
        id: defaultPaper.portfolio.id,
        name: defaultPaper.portfolio.name,
        environment: PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM,
        status: defaultPaper.portfolio.status
      }
    : null

  return {
    profiles: profiles.map(p => ({
      id: p.id,
      handle: p.handle,
      displayName: p.displayName,
      profileKind: p.profileKind,
      visibility: p.visibility,
      headline: p.headline ?? null,
      philosophy: p.philosophy ?? null,
      methodologyTags: Array.isArray(p.methodologyTags) ? p.methodologyTags : [],
      researchPartnerId: p.researchPartnerId ?? null,
      publishedAgentSnapshotId: p.publishedAgentSnapshotId ?? null,
      featuredScheduleId: p.featuredScheduleId ?? null,
      featuredPortfolioId: p.featuredPortfolioId ?? null,
      hasFeaturedPortfolio: Boolean(p.featuredPortfolioId),
      broadcasting: Boolean(p.broadcasting),
      broadcastingSince: p.broadcastingSince ?? null,
      revision: p.revision,
      createdAt: p.createdAt
    })),
    simulatedPortfolio: simPortfolio,
    researchPartners: partners,
    completedResearchSessions: completedSessions
      .filter(s => s.report && typeof s.report === 'object')
      .map(s => ({
        id: s.id,
        partnerId: s.partnerId,
        mandateVersion: s.mandateVersion,
        question: s.question.slice(0, 180),
        completedAt: s.completedAt
      })),
    botTemplates: templates
  }
}
