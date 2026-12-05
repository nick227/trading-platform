import { useEffect, useMemo, useState } from 'react'
import { loadPlatformBots, historyNote } from '../../platformBots/platformBotsApi'
import { loadCommunityResearchFeed, loadPublicProfiles, loadPublishedBuyLists } from '../../community/communityApi'
import { loadPublicStrategies, pctText } from '../../strategies/strategiesApi'
import { loadAccuracy, loadPotions } from '../../alphaEnginePublic/data'
import { listPath, profilePath } from '../../community/paths'
import { strategyDisplayName } from '../../../ui/strategyPresentation'
import { moneyWhole, plural } from '../../../ui/format'

export const SIGNATURE_HANDLES = ['julian', 'maya', 'evelyn', 'marcus']
const ROSTER_HANDLES = new Set(['julian', 'maya', 'evelyn', 'marcus', 'claire', 'adrian', 'victor', 'eleanor'])

export const PERSONALITY_PORTRAITS = Object.freeze({
  julian: '/images/personalities/julian.jpg',
  maya: '/images/personalities/maya.jpg',
  evelyn: '/images/personalities/evelyn.jpg',
  marcus: '/images/personalities/marcus.jpg',
})

function toMs(value) {
  if (!value) return 0
  const text = String(value)
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T21:00:00Z` : text
  const ms = new Date(iso).getTime()
  return Number.isFinite(ms) ? ms : 0
}

const INITIAL_SOURCE = { status: 'loading', data: null }

function withTimeout(promise, ms = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Request timed out')), ms)
    Promise.resolve(promise).then(
      (val) => {
        clearTimeout(timer)
        resolve(val)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      }
    )
  })
}

/**
 * Deduplicates platform bots by templateId, preferring canonical bots, higher
 * recorded fill counts, and fresher evaluation timestamps.
 */
export function dedupePlatformBots(rawBots = []) {
  const byKey = new Map()
  for (const bot of rawBots) {
    if (!bot) continue
    const key = bot.templateId || bot.botId
    if (!key) continue
    const prev = byKey.get(key)
    if (!prev) {
      byKey.set(key, bot)
      continue
    }
    const prevCanon = String(prev.botId ?? '').startsWith('bot_canonical_') ? 1 : 0
    const nextCanon = String(bot.botId ?? '').startsWith('bot_canonical_') ? 1 : 0
    const prevTx = Number(prev.transactionCount ?? 0)
    const nextTx = Number(bot.transactionCount ?? 0)
    const prevEval = toMs(prev.lastTransactionAt || prev.lastEvaluationAt)
    const nextEval = toMs(bot.lastTransactionAt || bot.lastEvaluationAt)

    if (
      nextCanon > prevCanon ||
      (nextCanon === prevCanon && nextTx > prevTx) ||
      (nextCanon === prevCanon && nextTx === prevTx && nextEval > prevEval)
    ) {
      byKey.set(key, bot)
    }
  }
  return [...byKey.values()]
}

/**
 * Derives aggregate platform KPIs from ready public responses.
 * Unavailable sources return null fields so the UI degrades cleanly to em dashes.
 */
export function derivePlatformStats({
  botsState,
  profilesState,
  strategiesState,
  buyListsState,
  accuracyState,
  potionsState,
}) {
  const botsReady = botsState?.status === 'ready'
  const rawBots = botsReady && Array.isArray(botsState.data?.bots) ? botsState.data.bots : []
  const bots = dedupePlatformBots(rawBots)
  const runningBots = bots.filter((b) => b.status === 'running')

  const profilesReady = profilesState?.status === 'ready'
  const profiles = profilesReady && Array.isArray(profilesState.data?.profiles) ? profilesState.data.profiles : []

  const strategiesReady = strategiesState?.status === 'ready'
  const strategies = strategiesReady
    ? (Array.isArray(strategiesState.data) ? strategiesState.data : (strategiesState.data?.strategies ?? []))
    : []

  const buyListsReady = buyListsState?.status === 'ready'
  const buyLists = buyListsReady && Array.isArray(buyListsState.data?.buyLists) ? buyListsState.data.buyLists : []

  const accuracyReady = accuracyState?.status === 'ready'
  const backtest = accuracyReady && Array.isArray(accuracyState.data?.backtest) ? accuracyState.data.backtest : []
  const weeklyEntry = backtest.find((c) => c.horizonSessions === 5) ?? null
  const monthlyEntry = backtest.find((c) => c.horizonSessions === 21) ?? null

  const potionsReady = potionsState?.status === 'ready'
  const potions = potionsReady && Array.isArray(potionsState.data?.potions) ? potionsState.data.potions : []
  const potionsCounts = potions.reduce(
    (acc, p) => {
      if (p.status === 'live') acc.live += 1
      else if (p.status === 'ready') acc.ready += 1
      else if (p.status === 'testing' || p.status === 'shadow') acc.testing += 1
      else if (p.status === 'failed') acc.failed += 1
      return acc
    },
    { live: 0, ready: 0, testing: 0, failed: 0 }
  )

  const asOfCandidates = [
    botsState?.data?.asOf,
    accuracyState?.data?.session,
    ...bots.map((b) => b.asOf),
  ].filter(Boolean)
  const latestAsOf = asOfCandidates.sort().at(-1) ?? null

  return {
    activePrograms: botsReady ? (runningBots.length > 0 ? runningBots.length : bots.length) : null,
    totalPrograms: botsReady ? bots.length : null,
    aiPrograms: botsReady ? bots.filter((b) => b.kind === 'ai').length : null,
    rulePrograms: botsReady ? bots.filter((b) => b.kind !== 'ai').length : null,
    recordedFills: botsReady
      ? bots.reduce((sum, b) => sum + (Number.isFinite(Number(b.transactionCount)) ? Number(b.transactionCount) : 0), 0)
      : null,
    publicProfiles: profilesReady ? profiles.length : null,
    personalityCount: profilesReady ? profiles.filter((p) => p.profileKind === 'platform_personality').length : null,
    agentCount: profilesReady ? profiles.filter((p) => p.profileKind === 'agent').length : null,
    publishedLists: buyListsReady ? buyLists.length : null,
    strategyCount: strategiesReady ? strategies.length : null,
    weeklyCoverage: typeof weeklyEntry?.coverage80 === 'number' ? weeklyEntry.coverage80 : null,
    monthlyCoverage: typeof monthlyEntry?.coverage80 === 'number' ? monthlyEntry.coverage80 : null,
    accuracyTarget: typeof accuracyState?.data?.target === 'number' ? accuracyState.data.target : 0.8,
    asOf: latestAsOf,
    potionsCounts: potionsReady ? potionsCounts : null,
  }
}

/**
 * Combines real recorded paper-bot activity, published community research, and
 * published buy/trade lists into a unified newest-first timeline.
 */
export function buildLivingTimeline({ bots = [], feedItems = [], buyLists = [] } = {}) {
  const items = []

  for (const bot of dedupePlatformBots(bots)) {
    const at = bot.lastTransactionAt || bot.lastEvaluationAt || bot.asOf
    if (!at || !bot.templateId) continue
    const actor = strategyDisplayName(bot)
    const traded = bot.historyState !== 'no_trades' && Number(bot.transactionCount ?? 0) > 0
    const headline = traded
      ? `${plural(bot.transactionCount, 'recorded fill')} · ${pctText(bot.returnPct)} (${moneyWhole(bot.equity)})`
      : `Watching · ${plural(bot.sessionsTracked ?? 0, 'session')} · no trades yet`

    items.push({
      id: `bot:${bot.templateId}`,
      stream: 'trades',
      at,
      tag: bot.kind === 'ai' ? 'AI Program' : 'Rule Program',
      actor,
      href: `/strategies/${encodeURIComponent(bot.templateId)}#recorded`,
      headline,
      detail: historyNote(bot),
      metric: traded ? pctText(bot.returnPct) : 'No trades',
      returnPct: traded ? bot.returnPct : null,
    })
  }

  for (const pub of feedItems) {
    const at = pub.publishedAt || pub.sessionDate
    if (!at || !pub.headline) continue
    const handle = pub.profile?.handle
    const actor = pub.profile?.displayName || (handle ? `@${handle}` : 'Community')
    items.push({
      id: `research:${pub.id ?? `${handle}:${at}`}`,
      stream: 'research',
      at,
      tag: pub.kind === 'finding' ? 'Research Finding' : 'Research Note',
      actor,
      href: handle ? profilePath(handle) : '/profiles',
      headline: pub.headline,
      detail: pub.summary || 'Published research session',
      metric: handle ? `@${handle}` : null,
      returnPct: null,
    })
  }

  for (const list of buyLists) {
    const at = list.lastFilledAt || list.publishedAt || list.createdAt
    if (!at || !list.name) continue
    const linesCount = Array.isArray(list.lines) ? list.lines.length : 0
    const fills = Number(list.recordedFillCount ?? 0)
    const detailParts = [plural(linesCount, 'symbol')]
    if (fills > 0) detailParts.push(plural(fills, 'recorded fill'))
    if (list.description) detailParts.push(list.description)

    items.push({
      id: `list:${list.id ?? list.slug ?? list.name}`,
      stream: 'lists',
      at,
      tag: list.listLabel || 'Watchlist',
      actor: list.author || 'Community',
      href: listPath(list),
      headline: list.name,
      detail: detailParts.join(' · '),
      metric: fills > 0 ? plural(fills, 'fill') : plural(linesCount, 'symbol'),
      returnPct: null,
    })
  }

  return items
    .filter((item) => item.headline && item.actor)
    .sort((a, b) => toMs(b.at) - toMs(a.at))
    .slice(0, 18)
}

/**
 * Selects featured TradeLoom AI personalities, prioritizing signature portrait-backed
 * starter personalities and recorded activity.
 */
export function selectFeaturedPersonalities(profiles = [], bots = [], limit = 4) {
  const botByTemplate = new Map()
  for (const bot of dedupePlatformBots(bots)) {
    if (bot.templateId) botByTemplate.set(bot.templateId, bot)
  }

  const signatureRank = (handle) => {
    const idx = SIGNATURE_HANDLES.indexOf(String(handle || '').toLowerCase())
    return idx === -1 ? 99 : idx
  }

  return profiles
    .filter((p) => p.profileKind === 'platform_personality' && p.handle)
    .sort((a, b) => {
      const sigDiff = (signatureRank(a.handle) < 99 ? 0 : 1) - (signatureRank(b.handle) < 99 ? 0 : 1)
      if (sigDiff !== 0) return sigDiff
      const rosterDiff =
        (ROSTER_HANDLES.has(String(a.handle).toLowerCase()) ? 0 : 1) -
        (ROSTER_HANDLES.has(String(b.handle).toLowerCase()) ? 0 : 1)
      if (rosterDiff !== 0) return rosterDiff
      const txDiff = (b.transactionCount ?? 0) - (a.transactionCount ?? 0)
      if (txDiff !== 0) return txDiff
      const pubDiff = (b.publishedResearchCount ?? 0) - (a.publishedResearchCount ?? 0)
      if (pubDiff !== 0) return pubDiff
      const orderDiff = signatureRank(a.handle) - signatureRank(b.handle)
      if (orderDiff !== 0) return orderDiff
      return String(a.displayName || a.handle).localeCompare(String(b.displayName || b.handle))
    })
    .slice(0, limit)
    .map((p) => {
      const handleKey = String(p.handle || '').toLowerCase()
      return {
        ...p,
        href: profilePath(p.handle),
        portraitUrl: PERSONALITY_PORTRAITS[handleKey] ?? null,
        matchedBot: p.templateId ? botByTemplate.get(p.templateId) ?? null : null,
      }
    })
}

/**
 * Fetches all public read-only homepage datasets independently of auth state.
 * Each source updates state as soon as it resolves so one slow endpoint never
 * blocks fast public feeds.
 */
export function usePublicHomeData() {
  const [state, setState] = useState({
    botsState: INITIAL_SOURCE,
    profilesState: INITIAL_SOURCE,
    feedState: INITIAL_SOURCE,
    strategiesState: INITIAL_SOURCE,
    buyListsState: INITIAL_SOURCE,
    accuracyState: INITIAL_SOURCE,
    potionsState: INITIAL_SOURCE,
  })

  useEffect(() => {
    let active = true

    const bind = (key, loader, fallback) => {
      Promise.resolve(loader)
        .then((value) => {
          if (active) setState((curr) => ({ ...curr, [key]: { status: 'ready', data: value ?? fallback } }))
        })
        .catch(() => {
          if (active) setState((curr) => ({ ...curr, [key]: { status: 'error', data: null } }))
        })
    }

    bind('botsState', loadPlatformBots(), { bots: [] })
    bind('profilesState', loadPublicProfiles(), { profiles: [] })
    bind('feedState', loadCommunityResearchFeed(), { items: [] })
    bind('strategiesState', loadPublicStrategies(), [])
    bind('buyListsState', loadPublishedBuyLists(), { buyLists: [] })
    bind('accuracyState', withTimeout(loadAccuracy(), 4000), null)
    bind('potionsState', loadPotions(), { potions: [] })

    return () => { active = false }
  }, [])

  const stats = useMemo(() => derivePlatformStats(state), [state])

  const bots = useMemo(
    () => dedupePlatformBots(state.botsState.status === 'ready' && Array.isArray(state.botsState.data?.bots) ? state.botsState.data.bots : []),
    [state.botsState]
  )

  const profiles = useMemo(
    () => (state.profilesState.status === 'ready' && Array.isArray(state.profilesState.data?.profiles) ? state.profilesState.data.profiles : []),
    [state.profilesState]
  )

  const feedItems = useMemo(
    () => (state.feedState.status === 'ready' && Array.isArray(state.feedState.data?.items) ? state.feedState.data.items : []),
    [state.feedState]
  )

  const strategies = useMemo(() => {
    if (state.strategiesState.status !== 'ready') return []
    const raw = state.strategiesState.data
    return Array.isArray(raw) ? raw : (Array.isArray(raw?.strategies) ? raw.strategies : [])
  }, [state.strategiesState])

  const buyLists = useMemo(
    () => (state.buyListsState.status === 'ready' && Array.isArray(state.buyListsState.data?.buyLists) ? state.buyListsState.data.buyLists : []),
    [state.buyListsState]
  )

  const timeline = useMemo(
    () => buildLivingTimeline({ bots, feedItems, buyLists }),
    [bots, feedItems, buyLists]
  )

  const pulseItems = useMemo(() => timeline.slice(0, 3), [timeline])

  const featuredPersonalities = useMemo(
    () => selectFeaturedPersonalities(profiles, bots, 4),
    [profiles, bots]
  )

  return {
    ...state,
    stats,
    bots,
    profiles,
    feedItems,
    strategies,
    buyLists,
    timeline,
    pulseItems,
    featuredPersonalities,
  }
}
