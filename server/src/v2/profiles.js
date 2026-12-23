// V2 Member Profiles & Follows service (implements docs/architecture/V2_MEMBER_PROFILES_SPEC.md).
// Reuses PublicProfile (profileKind: 'member'), ProfileFollow, PublishedPlan, JournalStats, and
// pure validators from profileDomain.js. Never touches profileViewService.js or publicProfiles.js.
import {
  formatHandle,
  validatePublicProfileInput,
  validatePublicProfilePatch,
} from '../services/community/profileDomain.js'
import { CommunityValidationError, CommunityForbiddenError } from '../services/community/errors.js'
import { trackedFills } from './position.js'
import { ENVIRONMENT, VERIFICATION, environmentOf, verificationOf } from './tradeClassification.js'
import { reviewOf } from './review.js'
import { classifyProcessDay, widenFigures } from './discipline.js'
import { simulationSession, isSimulationTradingDay } from '../execution/simulation/calendar.js'
import { todaySession } from './dayView.js'

export class ProfileError extends Error {
  constructor(message, code, statusCode = 400, field = null) {
    super(message)
    this.name = 'ProfileError'
    this.code = code
    this.statusCode = statusCode
    this.field = field
  }
}

export const DEFAULT_PRIVACY = Object.freeze({
  showDollarPnl: false,
  showProcessScore: false,
  showRuleStreak: false,
  showRMultiples: false,
  showClosedRecaps: false,
  recapDelayMode: 'next_session',
  showBrokerVerified: true,
})

const FORBIDDEN_LEGACY_KEYS = Object.freeze([
  'researchPartnerId',
  'publishedAgentSnapshotId',
  'featuredScheduleId',
  'featuredPortfolioId',
  'broadcasting',
])

const PERIOD_MONTH_RE = /^\d{4}-\d{2}$/
const AFTER_CLOSE_DELAY_MS = 15 * 60_000

const n = (v) => (v == null ? null : Number(v))
const r2 = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100)
const r3 = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 1000) / 1000)
const r4 = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10_000) / 10_000)

function assertNoLegacyKeys(body) {
  if (!body || typeof body !== 'object') return
  for (const key of FORBIDDEN_LEGACY_KEYS) {
    if (key in body && body[key] !== undefined && body[key] !== null && body[key] !== false) {
      throw new ProfileError(`Field "${key}" is not supported on v2 member profiles`, 'LEGACY_FIELD_FORBIDDEN', 400, key)
    }
  }
}

function cleanHandle(raw) {
  try {
    return formatHandle(raw)
  } catch (err) {
    if (err instanceof CommunityValidationError) {
      throw new ProfileError(err.message, err.code, 400, err.field)
    }
    throw err
  }
}

export function normalizePrivacy(row) {
  const src = row && typeof row === 'object' ? row : {}
  return {
    showDollarPnl: src.showDollarPnl === true,
    showProcessScore: src.showProcessScore === true,
    showRuleStreak: src.showRuleStreak === true,
    showRMultiples: src.showRMultiples === true,
    showClosedRecaps: src.showClosedRecaps === true,
    recapDelayMode: src.recapDelayMode === 'after_close' ? 'after_close' : 'next_session',
    showBrokerVerified: src.showBrokerVerified !== undefined ? src.showBrokerVerified === true : true,
  }
}

export function validatePrivacyPatch(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ProfileError('Privacy settings must be an object', 'BAD_REQUEST')
  }
  const out = { ...DEFAULT_PRIVACY }
  const boolKeys = [
    'showDollarPnl',
    'showProcessScore',
    'showRuleStreak',
    'showRMultiples',
    'showClosedRecaps',
    'showBrokerVerified',
  ]
  for (const k of boolKeys) {
    if (k in body && body[k] !== undefined) {
      if (typeof body[k] !== 'boolean') {
        throw new ProfileError(`${k} must be a boolean`, 'INVALID_PRIVACY', 400, k)
      }
      out[k] = body[k]
    }
  }
  if ('recapDelayMode' in body && body.recapDelayMode !== undefined) {
    if (body.recapDelayMode !== 'after_close' && body.recapDelayMode !== 'next_session') {
      throw new ProfileError('recapDelayMode must be "after_close" or "next_session"', 'INVALID_PRIVACY', 400, 'recapDelayMode')
    }
    out.recapDelayMode = body.recapDelayMode
  }
  return out
}

function nextDayIso(session) {
  return new Date(Date.parse(`${session}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
}

/**
 * When a published closed-trade recap becomes visible to non-owners.
 * - after_close:  session close + 15 minutes
 * - next_session: next XNYS trading session open (09:30 ET)
 */
export function computeVisibleAfter(session, recapDelayMode = 'next_session') {
  if (recapDelayMode === 'after_close') {
    const closeAt = simulationSession(session)?.closeAt
    const baseMs = closeAt ? Date.parse(closeAt) : Date.parse(`${session}T21:00:00.000Z`)
    return new Date(baseMs + AFTER_CLOSE_DELAY_MS)
  }
  let day = nextDayIso(session)
  for (let i = 0; i < 14; i += 1) {
    if (isSimulationTradingDay(day)) {
      const openAt = simulationSession(day)?.openAt
      return new Date(openAt ?? `${day}T14:30:00.000Z`)
    }
    day = nextDayIso(day)
  }
  return new Date(`${day}T14:30:00.000Z`)
}

/**
 * Classifies a trade's fill provenance strictly from tracked fills (excluding superseded manual fills
 * where supersededById != null and untracked shorts/exits).
 */
export function classifyTradeFillSource(fills = [], connById = new Map()) {
  const active = trackedFills(fills)
  const verification = verificationOf(active)
  if (!verification || verification === VERIFICATION.SELF_LOGGED) {
    return { fillSource: 'manual', verificationTier: 'none' }
  }
  if (verification === VERIFICATION.PARTIALLY_CONFIRMED) {
    return { fillSource: 'mixed', verificationTier: 'none' }
  }
  const env = environmentOf(active, connById)
  return {
    fillSource: 'broker',
    verificationTier: env === ENVIRONMENT.LIVE ? 'live_verified' : 'paper_verified',
  }
}

/**
 * Server-derived Broker-Verified badge from Slice 1's BrokerConnection + tracked source:'broker' fills.
 * Superseded manual fills (supersededById != null) are excluded via trackedFills().
 */
export function deriveBrokerVerification({ connections = [], closedTrades = [] } = {}) {
  const activeConns = connections.filter(
    (c) => c.status === 'active'
      && !c.revokedAt
      && !c.disconnectedAt
      && c.lastVerifiedAt != null
      && (c.environment === 'alpaca_paper' || c.environment === 'alpaca_live'),
  )
  const connById = new Map(connections.map((c) => [c.id, c]))
  let liveVerifiedTrades = 0
  let paperVerifiedTrades = 0
  for (const t of closedTrades) {
    const cls = classifyTradeFillSource(t.fills ?? [], connById)
    if (cls.fillSource === 'broker' && cls.verificationTier === 'live_verified') liveVerifiedTrades += 1
    else if (cls.fillSource === 'broker' && cls.verificationTier === 'paper_verified') paperVerifiedTrades += 1
  }
  const verifiedTrades = liveVerifiedTrades + paperVerifiedTrades
  const totalClosedTrades = closedTrades.length

  const liveConn = activeConns.find((c) => c.environment === 'alpaca_live') ?? null
  if (liveConn && liveVerifiedTrades >= 1) {
    return {
      tier: 'live_verified',
      provider: liveConn.provider ?? 'alpaca',
      environment: 'alpaca_live',
      label: 'Broker-verified · Live',
      verifiedTrades,
      totalClosedTrades,
      lastSyncedAt: liveConn.lastSyncedAt ?? liveConn.lastVerifiedAt,
    }
  }
  const paperConn = activeConns.find((c) => c.environment === 'alpaca_paper') ?? null
  if (paperConn && paperVerifiedTrades >= 1) {
    return {
      tier: 'paper_verified',
      provider: paperConn.provider ?? 'alpaca',
      environment: 'alpaca_paper',
      label: 'Paper broker-synced · Alpaca Paper',
      verifiedTrades,
      totalClosedTrades,
      lastSyncedAt: paperConn.lastSyncedAt ?? paperConn.lastVerifiedAt,
    }
  }
  return {
    tier: 'none',
    provider: null,
    environment: null,
    label: null,
    verifiedTrades,
    totalClosedTrades,
    lastSyncedAt: null,
  }
}

function parsePeriod(rawPeriod, now) {
  const period = rawPeriod ? String(rawPeriod).trim() : '30d'
  const today = todaySession(now)
  if (period === '30d' || period === '90d') {
    const days = period === '30d' ? 30 : 90
    const start = new Date(Date.parse(`${today}T12:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10)
    return { period, match: (s) => s >= start && s <= today }
  }
  if (PERIOD_MONTH_RE.test(period)) {
    return { period, match: (s) => s.startsWith(period) }
  }
  throw new ProfileError('period must be "30d", "90d", or "YYYY-MM"', 'BAD_PERIOD', 400, 'period')
}

function buildTradeFacts(event, rv, widens) {
  const v = event?.current ?? event?.versions?.[0] ?? null
  if (!v || !rv) return null
  const riskStop = n(v.sizingInputs?.riskStop ?? v.stopPrice)
  const plannedEntry = n(v.entryPrice)
  if (plannedEntry == null || riskStop == null) return null
  return {
    plannedEntry,
    riskStop,
    riskCents: n(v.sizingInputs?.riskCents) ?? 10_000,
    windowStartAt: v.windowStartAt ?? null,
    windowEndAt: v.windowEndAt ?? null,
    holdThroughClose: Boolean(v.holdThroughClose),
    firstVersionAt: (event.versions?.length ? event.versions.at(-1).createdAt : v.createdAt) ?? null,
    buy: { price: rv.buy, qty: rv.qty, at: rv.boughtAt },
    sell: rv.closed ? { price: rv.sell, at: rv.soldAt } : null,
    widened: widens.length > 0,
    checkIn: event.checkIn ?? null,
    gapThroughStop: false,
  }
}

export function computePeriodStats({ events = [], fills = [], alerts = [], connections = [], period = '30d', now = new Date() } = {}) {
  const { period: normalizedPeriod, match } = parsePeriod(period, now)
  const scopedEvents = events.filter((e) => e.kind === 'trade' && e.state !== 'cancelled' && match(e.session))
  const fillsByEvent = new Map()
  for (const f of fills) {
    const list = fillsByEvent.get(f.eventId) ?? []
    list.push(f)
    fillsByEvent.set(f.eventId, list)
  }
  const alertsByEvent = new Map()
  for (const a of alerts) {
    const list = alertsByEvent.get(a.eventId) ?? []
    list.push(a)
    alertsByEvent.set(a.eventId, list)
  }

  const closedTrades = []
  const bySession = new Map()
  for (const e of scopedEvents) {
    const eventFills = fillsByEvent.get(e.id) ?? []
    const current = e.current ?? e.versions?.[0] ?? null
    const rv = reviewOf({ ...e, current, fills: eventFills })
    const widens = (alertsByEvent.get(e.id) ?? []).filter((a) => a.kind === 'stop_widened')
    if (rv?.closed) {
      closedTrades.push({ event: e, rv, fills: eventFills })
    }
    const facts = buildTradeFacts({ ...e, current }, rv, widens)
    if (facts) {
      const list = bySession.get(e.session) ?? []
      list.push(facts)
      bySession.set(e.session, list)
    }
  }

  const sessions = [...bySession.keys()].sort()
  let cleanDays = 0
  let minorSlipDays = 0
  let ruleBreakDays = 0
  let currentCleanStreak = 0
  let longestCleanStreak = 0
  for (const sess of sessions) {
    const cal = simulationSession(sess)
    const { state } = classifyProcessDay({
      trades: bySession.get(sess),
      closeAt: cal?.closeAt ?? null,
    })
    if (state === 'clean') {
      cleanDays += 1
      currentCleanStreak += 1
      longestCleanStreak = Math.max(longestCleanStreak, currentCleanStreak)
    } else if (state === 'minor_slip') {
      minorSlipDays += 1
      currentCleanStreak = 0
    } else if (state === 'rule_break') {
      ruleBreakDays += 1
      currentCleanStreak = 0
    }
  }

  const judgedDays = cleanDays + minorSlipDays + ruleBreakDays
  const processScorePct = judgedDays > 0 ? r2((cleanDays / judgedDays) * 100) : null
  const trades = closedTrades.length
  const wins = closedTrades.filter((t) => t.rv.pnlCents > 0).length
  const winRate = trades > 0 ? r4(wins / trades) : null
  const rValues = closedTrades.map((t) => t.rv.r).filter((v) => v != null && Number.isFinite(v))
  const avgR = rValues.length > 0 ? r3(rValues.reduce((a, b) => a + b, 0) / rValues.length) : null
  const realizedPnlCents = trades > 0 ? closedTrades.reduce((a, t) => a + (t.rv.pnlCents ?? 0), 0) : 0

  // Verification is derived over the user's closed trades within the last 90 days (or the period window).
  const ninetyStart = new Date(Date.parse(`${todaySession(now)}T12:00:00Z`) - 89 * 86_400_000).toISOString().slice(0, 10)
  const verification = deriveBrokerVerification({
    connections,
    closedTrades: closedTrades.filter((t) => t.event.session >= ninetyStart),
  })
  const periodVerification = deriveBrokerVerification({ connections, closedTrades })

  return {
    period: normalizedPeriod,
    trades,
    winRate,
    avgR,
    realizedPnlCents,
    cleanDays,
    minorSlipDays,
    ruleBreakDays,
    processScorePct,
    currentCleanStreak,
    longestCleanStreak,
    verifiedTrades: periodVerification.verifiedTrades,
    totalClosedTrades: periodVerification.totalClosedTrades,
    verification: {
      ...verification,
      verifiedTrades: periodVerification.verifiedTrades,
      totalClosedTrades: periodVerification.totalClosedTrades,
    },
  }
}

/** Fail-closed public DTO builder (allowlist only — never spreads Prisma rows). */
export function projectPublicProfile({ profile, privacy, followerCount = 0, isFollowing = false, isOwner = false, stats = null, verification = null }) {
  const perms = normalizePrivacy(privacy)
  const showBadge = perms.showBrokerVerified && verification && verification.tier !== 'none'
  const out = {
    handle: profile.handle,
    displayName: profile.displayName,
    headline: profile.headline ?? null,
    philosophy: profile.philosophy ?? null,
    methodologyTags: Array.isArray(profile.methodologyTags) ? profile.methodologyTags.slice(0, 8) : [],
    visibility: profile.visibility,
    isOwner: Boolean(isOwner),
    isFollowing: Boolean(isFollowing),
    followerCount,
    verification: showBadge ? {
      tier: verification.tier,
      provider: verification.provider,
      environment: verification.environment,
      label: verification.label,
      verifiedTrades: verification.verifiedTrades,
      totalClosedTrades: verification.totalClosedTrades,
      lastSyncedAt: verification.lastSyncedAt ?? null,
    } : null,
    capabilities: {
      showClosedRecaps: perms.showClosedRecaps,
      recapDelayMode: perms.recapDelayMode,
      showDollarPnl: perms.showDollarPnl,
    },
  }
  if (stats) {
    const publicStats = {
      period: stats.period,
      trades: stats.trades,
      winRate: stats.winRate,
      processScore: perms.showProcessScore && stats.processScorePct != null ? {
        pct: stats.processScorePct,
        cleanDays: stats.cleanDays,
        minorSlipDays: stats.minorSlipDays,
        ruleBreakDays: stats.ruleBreakDays,
      } : null,
      streak: perms.showRuleStreak ? {
        current: stats.currentCleanStreak,
        longest: stats.longestCleanStreak,
      } : null,
    }
    if (perms.showRMultiples && stats.avgR != null) {
      publicStats.avgR = stats.avgR
    }
    if (perms.showDollarPnl) {
      publicStats.realizedPnlCents = stats.realizedPnlCents
    }
    out.stats = publicStats
  }
  return out
}

/** Fail-closed public recap DTO builder (omits $ and R unless opted in; never exposes eventId or qty). */
export function projectPublicRecap(recap, privacy, extra = {}) {
  const perms = normalizePrivacy(privacy)
  const out = {
    id: recap.id,
    session: recap.session,
    symbol: recap.symbol,
    setupId: recap.setupId ?? null,
    exitKind: recap.exitKind ?? null,
    checkIn: recap.checkIn ?? null,
    processState: recap.processState,
    closed: true,
    fillSource: recap.fillSource,
    verificationTier: recap.verificationTier,
    note: recap.note ?? null,
    visibleAfter: recap.visibleAfter instanceof Date ? recap.visibleAfter.toISOString() : recap.visibleAfter,
    publishedAt: recap.publishedAt instanceof Date ? recap.publishedAt.toISOString() : recap.publishedAt,
    ...extra,
  }
  if (perms.showRMultiples && recap.rMultiple != null) {
    out.rMultiple = Number(recap.rMultiple)
  }
  if (perms.showDollarPnl) {
    if (recap.pnlCents != null) out.pnlCents = recap.pnlCents
    if (recap.tiltTaxCents != null && recap.tiltTaxCents > 0) out.tiltTaxCents = recap.tiltTaxCents
  }
  return out
}

async function loadUserActivity(prisma, userId) {
  const [events, fills, alerts, connections] = await Promise.all([
    prisma.calendarEvent.findMany({
      where: { userId, kind: 'trade', state: { notIn: ['cancelled', 'archived'] } },
      include: { versions: { orderBy: { version: 'desc' } } },
    }),
    prisma.tradeFill.findMany({ where: { userId }, orderBy: { filledAt: 'asc' } }),
    prisma.alertFire.findMany({ where: { kind: { in: ['stop_widened'] } } }),
    prisma.brokerConnection.findMany({ where: { userId } }),
  ])
  const eventIds = new Set(events.map((e) => e.id))
  return {
    events,
    fills,
    alerts: alerts.filter((a) => eventIds.has(a.eventId)),
    connections,
  }
}

async function loadPrivacy(prisma, profileId) {
  const row = await prisma.memberProfilePrivacy.findUnique({ where: { profileId } })
  return normalizePrivacy(row)
}

async function findMemberByHandle(prisma, rawHandle) {
  const handle = cleanHandle(rawHandle)
  const profile = await prisma.publicProfile.findUnique({ where: { handle } })
  if (!profile || profile.profileKind !== 'member' || profile.status !== 'active') return null
  return profile
}

function assertVisible(profile, viewerUserId) {
  if (!profile) throw new ProfileError('Profile not found', 'PROFILE_NOT_FOUND', 404)
  if (profile.visibility !== 'public' && profile.ownerUserId !== viewerUserId) {
    throw new ProfileError('Profile not found', 'PROFILE_NOT_FOUND', 404)
  }
}

export async function getMyProfile(prisma, { userId, now = new Date() }) {
  const profile = await prisma.publicProfile.findUnique({ where: { primaryOwnerKey: userId } })
  if (!profile || profile.profileKind !== 'member' || profile.status !== 'active') {
    return { profile: null, privacy: { ...DEFAULT_PRIVACY }, verification: { tier: 'none', provider: null, environment: null, label: null, verifiedTrades: 0, totalClosedTrades: 0, lastSyncedAt: null }, counts: { followers: 0, following: 0 } }
  }
  const [privacy, activity, followers, following] = await Promise.all([
    loadPrivacy(prisma, profile.id),
    loadUserActivity(prisma, userId),
    prisma.profileFollow.count({ where: { profileId: profile.id } }),
    prisma.profileFollow.count({ where: { followerUserId: userId } }),
  ])
  const stats = computePeriodStats({ ...activity, period: '90d', now })
  return {
    profile: {
      handle: profile.handle,
      displayName: profile.displayName,
      headline: profile.headline ?? null,
      philosophy: profile.philosophy ?? null,
      methodologyTags: Array.isArray(profile.methodologyTags) ? profile.methodologyTags.slice(0, 8) : [],
      visibility: profile.visibility,
      isOwner: true,
      followerCount: followers,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    },
    privacy,
    verification: stats.verification,
    counts: { followers, following },
  }
}

export async function createMyProfile(prisma, { userId, body = {} }) {
  assertNoLegacyKeys(body)
  const existingOwner = await prisma.publicProfile.findUnique({ where: { primaryOwnerKey: userId } })
  if (existingOwner) {
    throw new ProfileError('Member profile already exists', 'PROFILE_EXISTS', 409)
  }
  let validated
  try {
    validated = validatePublicProfileInput(
      {
        handle: body.handle,
        displayName: body.displayName,
        profileKind: 'member',
        visibility: body.visibility ?? 'private',
        headline: body.headline,
        philosophy: body.philosophy,
        methodologyTags: body.methodologyTags,
      },
      { ownerUserId: userId },
    )
  } catch (err) {
    if (err instanceof CommunityValidationError || err instanceof CommunityForbiddenError) {
      const status = err.code === 'RESERVED_HANDLE' ? 422 : err.statusCode
      throw new ProfileError(err.message, err.code, status, err.field ?? null)
    }
    throw err
  }
  const taken = await prisma.publicProfile.findUnique({ where: { handle: validated.handle } })
  if (taken) {
    throw new ProfileError('That handle is already taken', 'HANDLE_TAKEN', 409, 'handle')
  }
  const profile = await prisma.publicProfile.create({ data: { ...validated, methodologyTags: [...validated.methodologyTags] } })
  const privacy = await prisma.memberProfilePrivacy.create({ data: { profileId: profile.id, ...DEFAULT_PRIVACY } })
  return {
    profile: {
      handle: profile.handle,
      displayName: profile.displayName,
      headline: profile.headline ?? null,
      philosophy: profile.philosophy ?? null,
      methodologyTags: profile.methodologyTags,
      visibility: profile.visibility,
      isOwner: true,
      followerCount: 0,
    },
    privacy: normalizePrivacy(privacy),
  }
}

export async function updateMyProfile(prisma, { userId, body = {} }) {
  assertNoLegacyKeys(body)
  const existing = await prisma.publicProfile.findUnique({ where: { primaryOwnerKey: userId } })
  if (!existing || existing.profileKind !== 'member' || existing.status !== 'active') {
    throw new ProfileError('Profile not found', 'PROFILE_NOT_FOUND', 404)
  }
  let patch
  try {
    patch = validatePublicProfilePatch(body, existing)
  } catch (err) {
    if (err instanceof CommunityValidationError) {
      throw new ProfileError(err.message, err.code, 400, err.field ?? null)
    }
    throw err
  }
  const updated = await prisma.publicProfile.update({
    where: { id: existing.id },
    data: {
      ...patch,
      ...(patch.methodologyTags ? { methodologyTags: [...patch.methodologyTags] } : {}),
      revision: { increment: 1 },
    },
  })
  return {
    profile: {
      handle: updated.handle,
      displayName: updated.displayName,
      headline: updated.headline ?? null,
      philosophy: updated.philosophy ?? null,
      methodologyTags: Array.isArray(updated.methodologyTags) ? updated.methodologyTags : [],
      visibility: updated.visibility,
      isOwner: true,
    },
  }
}

export async function updateMyPrivacy(prisma, { userId, body = {} }) {
  const existing = await prisma.publicProfile.findUnique({ where: { primaryOwnerKey: userId } })
  if (!existing || existing.profileKind !== 'member' || existing.status !== 'active') {
    throw new ProfileError('Profile not found', 'PROFILE_NOT_FOUND', 404)
  }
  const next = validatePrivacyPatch(body)
  const saved = await prisma.memberProfilePrivacy.upsert({
    where: { profileId: existing.id },
    create: { profileId: existing.id, ...next },
    update: next,
  })
  return { privacy: normalizePrivacy(saved) }
}

export async function publishRecap(prisma, { userId, eventId, note = null, now = new Date() }) {
  if (!eventId || typeof eventId !== 'string') {
    throw new ProfileError('eventId is required', 'BAD_REQUEST', 400, 'eventId')
  }
  const profile = await prisma.publicProfile.findUnique({ where: { primaryOwnerKey: userId } })
  if (!profile || profile.profileKind !== 'member' || profile.status !== 'active') {
    throw new ProfileError('Create your member profile before publishing recaps', 'PROFILE_NOT_FOUND', 404)
  }
  const existingRecap = await prisma.publishedTradeRecap.findUnique({
    where: { profileId_eventId: { profileId: profile.id, eventId } },
  })
  if (existingRecap) {
    throw new ProfileError('This trade recap is already published', 'ALREADY_PUBLISHED', 409)
  }
  const event = await prisma.calendarEvent.findUnique({
    where: { id: eventId },
    include: { versions: { orderBy: { version: 'desc' } } },
  })
  if (!event || event.userId !== userId || event.kind !== 'trade') {
    throw new ProfileError('Trade event not found', 'EVENT_NOT_FOUND', 404)
  }
  const fills = await prisma.tradeFill.findMany({ where: { eventId: event.id }, orderBy: { filledAt: 'asc' } })
  const current = event.versions?.[0] ?? null
  const rv = reviewOf({ ...event, current, fills })
  if (!rv || !rv.closed || rv.openQty > 0) {
    throw new ProfileError('Only fully closed trades can be published as recaps', 'TRADE_NOT_CLOSED', 422)
  }
  const [alerts, connections, privacy] = await Promise.all([
    prisma.alertFire.findMany({ where: { eventId: event.id, kind: 'stop_widened' } }),
    prisma.brokerConnection.findMany({ where: { userId } }),
    loadPrivacy(prisma, profile.id),
  ])
  const connById = new Map(connections.map((c) => [c.id, c]))
  const { fillSource, verificationTier } = classifyTradeFillSource(fills, connById)
  const facts = buildTradeFacts({ ...event, current }, rv, alerts)
  const cal = simulationSession(event.session)
  const processState = facts
    ? classifyProcessDay({ trades: [facts], closeAt: cal?.closeAt ?? null }).state
    : 'clean'
  const widestStop = alerts.length ? Math.min(...alerts.map((a) => Number(a.price)).filter(Number.isFinite)) : null
  const { tiltTaxCents } = widenFigures({
    buy: { price: rv.buy, qty: rv.qty },
    riskStop: rv.planned?.riskStop,
    widestStop,
    pnlCents: rv.pnlCents,
  })
  const cleanNote = note == null ? null : String(note).trim().slice(0, 280) || null
  const visibleAfter = computeVisibleAfter(event.session, privacy.recapDelayMode)
  const saved = await prisma.publishedTradeRecap.create({
    data: {
      profileId: profile.id,
      eventId: event.id,
      session: event.session,
      symbol: event.symbol,
      setupId: event.setupId ?? event.originRuleId ?? null,
      exitKind: rv.slippage?.exitKind ?? null,
      checkIn: event.checkIn ?? null,
      processState,
      rMultiple: rv.r != null ? r3(rv.r) : null,
      pnlCents: rv.pnlCents ?? null,
      tiltTaxCents: tiltTaxCents > 0 ? tiltTaxCents : null,
      fillSource,
      verificationTier,
      note: cleanNote,
      visibleAfter,
      publishedAt: now,
    },
  })
  return { recap: projectPublicRecap(saved, privacy) }
}

export async function deleteRecap(prisma, { userId, recapId }) {
  const profile = await prisma.publicProfile.findUnique({ where: { primaryOwnerKey: userId } })
  if (!profile || profile.profileKind !== 'member' || profile.status !== 'active') {
    throw new ProfileError('Profile not found', 'PROFILE_NOT_FOUND', 404)
  }
  const recap = await prisma.publishedTradeRecap.findUnique({ where: { id: recapId } })
  if (!recap || recap.profileId !== profile.id) {
    throw new ProfileError('Recap not found', 'RECAP_NOT_FOUND', 404)
  }
  await prisma.publishedTradeRecap.delete({ where: { id: recap.id } })
  return { deleted: true }
}

export async function getProfileByHandle(prisma, { handle, viewerUserId = null, period = '30d', now = new Date() }) {
  const profile = await findMemberByHandle(prisma, handle)
  assertVisible(profile, viewerUserId)
  const isOwner = Boolean(viewerUserId && profile.ownerUserId === viewerUserId)
  const [privacy, activity, followerCount, followRow] = await Promise.all([
    loadPrivacy(prisma, profile.id),
    loadUserActivity(prisma, profile.ownerUserId),
    prisma.profileFollow.count({ where: { profileId: profile.id } }),
    viewerUserId && !isOwner
      ? prisma.profileFollow.findUnique({ where: { followerUserId_profileId: { followerUserId: viewerUserId, profileId: profile.id } } })
      : null,
  ])
  const stats = computePeriodStats({ ...activity, period, now })
  if (prisma.journalStats?.upsert) {
    await prisma.journalStats.upsert({
      where: { profileId_period: { profileId: profile.id, period: stats.period } },
      create: {
        profileId: profile.id,
        period: stats.period,
        trades: stats.trades,
        winRate: stats.winRate,
        avgR: stats.avgR,
        cleanDays: stats.cleanDays,
        minorSlipDays: stats.minorSlipDays,
        ruleBreakDays: stats.ruleBreakDays,
        processScorePct: stats.processScorePct,
        currentCleanStreak: stats.currentCleanStreak,
        longestCleanStreak: stats.longestCleanStreak,
        verifiedTrades: stats.verifiedTrades,
        totalClosedTrades: stats.totalClosedTrades,
      },
      update: {
        trades: stats.trades,
        winRate: stats.winRate,
        avgR: stats.avgR,
        cleanDays: stats.cleanDays,
        minorSlipDays: stats.minorSlipDays,
        ruleBreakDays: stats.ruleBreakDays,
        processScorePct: stats.processScorePct,
        currentCleanStreak: stats.currentCleanStreak,
        longestCleanStreak: stats.longestCleanStreak,
        verifiedTrades: stats.verifiedTrades,
        totalClosedTrades: stats.totalClosedTrades,
      },
    }).catch(() => {})
  }
  return projectPublicProfile({
    profile,
    privacy,
    followerCount,
    isFollowing: Boolean(followRow),
    isOwner,
    stats,
    verification: stats.verification,
  })
}

export async function listProfileRecaps(prisma, { handle, viewerUserId = null, limit = 20, now = new Date() }) {
  const profile = await findMemberByHandle(prisma, handle)
  assertVisible(profile, viewerUserId)
  const isOwner = Boolean(viewerUserId && profile.ownerUserId === viewerUserId)
  const privacy = await loadPrivacy(prisma, profile.id)
  if (!privacy.showClosedRecaps && !isOwner) {
    return { enabled: false, items: [], nextCursor: null }
  }
  const take = Math.min(50, Math.max(1, Number(limit) || 20))
  const rows = await prisma.publishedTradeRecap.findMany({
    where: {
      profileId: profile.id,
      ...(isOwner ? {} : { visibleAfter: { lte: now } }),
    },
    orderBy: { session: 'desc' },
    take,
  })
  return {
    enabled: privacy.showClosedRecaps,
    items: rows.map((r) => projectPublicRecap(r, privacy)),
    nextCursor: null,
  }
}

export async function listProfilePlans(prisma, { handle, viewerUserId = null, limit = 14, now = new Date() }) {
  const profile = await findMemberByHandle(prisma, handle)
  assertVisible(profile, viewerUserId)
  const isOwner = Boolean(viewerUserId && profile.ownerUserId === viewerUserId)
  const privacy = await loadPrivacy(prisma, profile.id)
  if (!privacy.showClosedRecaps && !isOwner) {
    return { items: [], nextCursor: null }
  }
  const take = Math.min(30, Math.max(1, Number(limit) || 14))
  const rows = await prisma.publishedPlan.findMany({
    where: { profileId: profile.id },
    orderBy: { session: 'desc' },
  })
  const visible = rows
    .filter((p) => isOwner || computeVisibleAfter(p.session, 'after_close') <= now)
    .slice(0, take)
    .map((p) => ({
      session: p.session,
      publishedAt: p.publishedAt instanceof Date ? p.publishedAt.toISOString() : p.publishedAt,
      cards: p.cards,
    }))
  return { items: visible, nextCursor: null }
}

export async function listDirectory(prisma, { q = '', tag = '', verifiedOnly = false, limit = 20, viewerUserId = null, now = new Date() } = {}) {
  const take = Math.min(50, Math.max(1, Number(limit) || 20))
  const needle = String(q ?? '').trim().toLowerCase()
  const tagNeedle = String(tag ?? '').trim().toLowerCase()
  const rows = await prisma.publicProfile.findMany({
    where: { profileKind: 'member', visibility: 'public', status: 'active' },
    orderBy: { handle: 'asc' },
  })
  const filtered = rows.filter((p) => {
    if (needle && !p.handle.includes(needle) && !p.displayName.toLowerCase().includes(needle)) return false
    if (tagNeedle && !(Array.isArray(p.methodologyTags) && p.methodologyTags.some((t) => String(t).toLowerCase() === tagNeedle))) return false
    return true
  })
  const items = []
  for (const profile of filtered) {
    const [privacy, followerCount, activity, followRow] = await Promise.all([
      loadPrivacy(prisma, profile.id),
      prisma.profileFollow.count({ where: { profileId: profile.id } }),
      loadUserActivity(prisma, profile.ownerUserId),
      viewerUserId
        ? prisma.profileFollow.findUnique({ where: { followerUserId_profileId: { followerUserId: viewerUserId, profileId: profile.id } } })
        : null,
    ])
    const stats = computePeriodStats({ ...activity, period: '90d', now })
    if (verifiedOnly && (!privacy.showBrokerVerified || stats.verification.tier === 'none')) continue
    items.push(projectPublicProfile({
      profile,
      privacy,
      followerCount,
      isFollowing: Boolean(followRow),
      isOwner: Boolean(viewerUserId && profile.ownerUserId === viewerUserId),
      verification: stats.verification,
    }))
    if (items.length >= take) break
  }
  return { items, nextCursor: null }
}

export async function followProfile(prisma, { followerUserId, handle }) {
  const profile = await findMemberByHandle(prisma, handle)
  if (!profile || profile.visibility !== 'public') {
    throw new ProfileError('Profile not found', 'PROFILE_NOT_FOUND', 404)
  }
  if (profile.ownerUserId === followerUserId) {
    throw new ProfileError('You cannot follow your own profile', 'CANNOT_FOLLOW_SELF', 422)
  }
  await prisma.profileFollow.upsert({
    where: { followerUserId_profileId: { followerUserId, profileId: profile.id } },
    create: { followerUserId, profileId: profile.id },
    update: {},
  })
  const followerCount = await prisma.profileFollow.count({ where: { profileId: profile.id } })
  return { following: true, followerCount }
}

export async function unfollowProfile(prisma, { followerUserId, handle }) {
  const profile = await findMemberByHandle(prisma, handle)
  if (!profile) {
    throw new ProfileError('Profile not found', 'PROFILE_NOT_FOUND', 404)
  }
  await prisma.profileFollow.deleteMany({
    where: { followerUserId, profileId: profile.id },
  })
  const followerCount = await prisma.profileFollow.count({ where: { profileId: profile.id } })
  return { following: false, followerCount }
}

export async function listFollowing(prisma, { userId, limit = 50, now = new Date() }) {
  const take = Math.min(100, Math.max(1, Number(limit) || 50))
  const follows = await prisma.profileFollow.findMany({
    where: { followerUserId: userId },
    orderBy: { createdAt: 'desc' },
    take,
  })
  const items = []
  for (const f of follows) {
    const profile = await prisma.publicProfile.findUnique({ where: { id: f.profileId } })
    if (!profile || profile.profileKind !== 'member' || profile.status !== 'active' || profile.visibility !== 'public') continue
    const [privacy, followerCount, activity] = await Promise.all([
      loadPrivacy(prisma, profile.id),
      prisma.profileFollow.count({ where: { profileId: profile.id } }),
      loadUserActivity(prisma, profile.ownerUserId),
    ])
    const stats = computePeriodStats({ ...activity, period: '90d', now })
    items.push(projectPublicProfile({
      profile,
      privacy,
      followerCount,
      isFollowing: true,
      isOwner: false,
      verification: stats.verification,
    }))
  }
  return { items, nextCursor: null }
}

export async function listFollowingRecaps(prisma, { userId, limit = 20, now = new Date() }) {
  const take = Math.min(50, Math.max(1, Number(limit) || 20))
  const follows = await prisma.profileFollow.findMany({ where: { followerUserId: userId } })
  const items = []
  for (const f of follows) {
    const profile = await prisma.publicProfile.findUnique({ where: { id: f.profileId } })
    if (!profile || profile.profileKind !== 'member' || profile.status !== 'active' || profile.visibility !== 'public') continue
    const privacy = await loadPrivacy(prisma, profile.id)
    if (!privacy.showClosedRecaps) continue
    const rows = await prisma.publishedTradeRecap.findMany({
      where: { profileId: profile.id, visibleAfter: { lte: now } },
      orderBy: { session: 'desc' },
      take,
    })
    for (const r of rows) {
      items.push(projectPublicRecap(r, privacy, { handle: profile.handle, displayName: profile.displayName }))
    }
  }
  items.sort((a, b) => (a.session < b.session ? 1 : a.session > b.session ? -1 : 0))
  return { items: items.slice(0, take), nextCursor: null }
}
