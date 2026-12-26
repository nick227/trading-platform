import { RISK_DEFAULTS } from '../../../src/v2/risk.js'
// Minimal in-memory stand-in for the v2 Prisma models used by the Slice A services.
let seq = 0
const id = (p) => `${p}_${++seq}`

function matches(row, where = {}) {
  return Object.entries(where).every(([k, cond]) => {
    if (k === 'OR') return cond.some((w) => matches(row, w))
    if (k === 'AND') return cond.every((w) => matches(row, w))
    const v = row[k]
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('in' in cond) return cond.in.includes(v)
      if ('notIn' in cond) return !cond.notIn.includes(v)
      if ('startsWith' in cond) return String(v).startsWith(cond.startsWith)
      if ('not' in cond) return cond.not === null ? v != null : v !== cond.not
      if ('gt' in cond) return v > cond.gt
      if ('gte' in cond || 'lt' in cond || 'lte' in cond) return (!('gte' in cond) || v >= cond.gte) && (!('lt' in cond) || v < cond.lt) && (!('lte' in cond) || v <= cond.lte)
      return false
    }
    return v === cond
  })
}

// Prisma's { increment: n } update operator.
function apply(row, data) {
  for (const [k, v] of Object.entries(data)) row[k] = v && typeof v === 'object' && 'increment' in v ? (row[k] ?? 0) + v.increment : v
  return row
}

function table(rows, prefix, { defaults = {}, key = null } = {}) {
  const t = {
    rows,
    async findUnique({ where }) {
      if (where.id != null) return rows.find((r) => r.id === where.id) ?? null
      if (key) { const k = key.every((f) => f in where) ? where : Object.values(where)[0]; return rows.find((r) => key.every((f) => r[f] === k[f])) ?? null }
      return rows.find((r) => matches(r, where)) ?? null
    },
    async findFirst({ where, orderBy }) { return (await t.findMany({ where, orderBy }))[0] ?? null },
    async findMany({ where, orderBy, take } = {}) {
      let out = rows.filter((r) => matches(r, where))
      if (orderBy) { const [[f, dir]] = Object.entries(orderBy); out = [...out].sort((a, b) => (a[f] > b[f] ? 1 : -1) * (dir === 'desc' ? -1 : 1)) }
      return take ? out.slice(0, take) : out
    },
    async create({ data }) {
      const row = { id: id(prefix), createdAt: new Date(), updatedAt: new Date(), ...defaults, ...data }
      rows.push(row); return row
    },
    async update({ where, data }) {
      const r = key && key.every((f) => f in where) ? rows.find((x) => key.every((f) => x[f] === where[f])) : rows.find((x) => (where.id != null ? x.id === where.id : matches(x, where)))
      if (!r) throw Object.assign(new Error('Record to update not found'), { code: 'P2025' })
      apply(r, data); r.updatedAt = new Date(); return r
    },
    async updateMany({ where, data }) { const hit = rows.filter((r) => matches(r, where)); hit.forEach((r) => Object.assign(r, data)); return { count: hit.length } },
    async createMany({ data }) { for (const d of data) await t.create({ data: d }); return { count: data.length } },
    async count({ where }) { return rows.filter((r) => matches(r, where)).length },
    async deleteMany({ where }) { const keep = rows.filter((r) => !matches(r, where)); const n = rows.length - keep.length; rows.splice(0, rows.length, ...keep); return { count: n } },
    async delete({ where }) { const i = rows.findIndex((r) => r.id === where.id); return rows.splice(i, 1)[0] },
    async upsert({ where, create, update }) {
      const found = await t.findUnique({ where })
      if (found) { apply(found, update); return found }
      return t.create({ data: create })
    },
  }
  return t
}

export function memoryPrisma({ predictions = [], riskDays = [], profiles = [], bars = [] } = {}) {
  const versions = table([], 'ver', { defaults: { mode: 'watching', side: 'long', triggerMode: 'cross', holdThroughClose: false, startBufferAt: null } })
  const events = table([], 'evt', { defaults: { origin: 'planned' } })
  const withVersions = (e, inc) => {
    if (!inc?.versions) return e
    const vs = versions.rows.filter((v) => v.eventId === e.id).sort((a, b) => b.version - a.version)
    return { ...e, versions: inc.versions.take ? vs.slice(0, inc.versions.take) : vs }
  }
  const calendarEvent = {
    ...events,
    async create({ data, include }) {
      const { versions: nested, ...rest } = data
      const e = await events.create({ data: rest })
      for (const v of nested?.create ?? []) await versions.create({ data: { ...v, eventId: e.id } })
      return withVersions(e, include)
    },
    async findUnique(args) { const e = await events.findUnique(args); return e && withVersions(e, args.include) },
    async findMany(args = {}) { return (await events.findMany(args)).map((e) => withVersions(e, args.include)) },
  }
  const db = {
    setupPrediction: table(predictions, 'pred'),
    calendarEvent,
    calendarEventVersion: versions,
    predictionAdjustment: table([], 'adj'),
    alertFire: table([], 'alert', { defaults: { price: null } }),
    // Column defaults, as the database applies them.
    riskProfile: table(profiles, 'rp', { key: ['userId'], defaults: { ...RISK_DEFAULTS, pendingChanges: null, pendingEffectiveSession: null } }),
    riskDayState: table(riskDays, 'rds', { key: ['userId', 'session'] }),
    // Column defaults as the database applies them (Slice 1 broker columns are NULL on manual fills).
    tradeFill: table([], 'fill', { defaults: { source: 'manual', supersededById: null, brokerConnectionId: null, externalFillId: null, externalOrderId: null, matchStatus: null } }),
    practiceTrade: table([], 'practice'),
    brokerConnection: table([], 'bcn', { defaults: { provider: 'alpaca', environment: 'alpaca_paper', authMode: 'api_key', status: 'active', syncStatus: 'idle',
      lastSyncedAt: null, lastCursor: null, lastError: null, syncLeaseUntil: null, accountSnapshot: null, revokedAt: null, disconnectedAt: null } }),
    brokerPosition: table([], 'bpos', { defaults: { coveredQty: 0, hadStop: false, unprotectedSince: null, alertedAt: null, remindedAt: null, mentalStopAt: null, eventId: null, stopPrice: null } }),
    adminAuditLog: table([], 'aud'),
    pushSubscription: table([], 'push'),
    alertWebhook: table([], 'hook'),
    intradayBar: table(bars, 'bar'),
    setupOutcome: table([], 'out', { key: ['predictionId', 'basis'] }),
    instrument: table([], 'ins'),
    marketFeedState: table([], 'mfs', { key: ['symbol'] }),
    symbolBackfillStatus: table([], 'sbs', { key: ['symbol'], defaults: { tier: 'expanded', storedSessions: 0, status: 'queued', progressPct: 0, lastError: null, lastViewedAt: null } }),
    symbolBackfillRequest: table([], 'sbr'),
    aiDeskTurn: table([], 'turn'),
    aiStance: table([], 'stance'),
    deskMessage: table([], 'dmsg', { key: ['userId', 'dedupeKey'], defaults: { kind: 'system', session: null, dismissedAt: null } }),
    userPreference: table([], 'pref', { key: ['userId'] }),
    sessionRitual: table([], 'rit', { key: ['userId', 'session'], defaults: { sitOutBandsPlaced: false, riskOverrideCents: null, limitsConfirmedAt: null, sessionNote: null } }),
    userWatchlistItem: table([], 'wl'),
    user: table([], 'usr'),
    // Slice 2A execution ledger.
    brokerOrder: table([], 'bord', { defaults: { brokerOrderId: null, filledQty: 0, reservedRiskCents: 0, reservationReleasedAt: null, releaseReason: null,
      submitAttemptedAt: null, lastBrokerSyncAt: null, rejectReason: null, limitPrice: null, stopPrice: null, targetPrice: null, request: null, parentClientOrderId: null } }),
    tradeMetricFact: table([], 'tmf', { key: ['sourceExecutionId'] }),
    userExecutionState: table([], 'ues', { key: ['userId'], defaults: { optedInAt: null, pausedAt: null, flattenGeneration: 0, lockVersion: 0 } }),
    scheduledJobRun: table([], 'job', { defaults: { session: null, attempt: 1, reason: null, details: null, finishedAt: null, durationMs: null } }),
    workerStatus: table([], 'wrk', { key: ['id'], defaults: { health: null } }),
    // V2 Member Profiles.
    publicProfile: table([], 'prof', { defaults: { visibility: 'private', status: 'active', revision: 0, broadcasting: false, broadcastingSince: null, methodologyTags: [], headline: null, philosophy: null, primaryOwnerKey: null, researchPartnerId: null, publishedAgentSnapshotId: null, featuredScheduleId: null, featuredPortfolioId: null, archivedAt: null } }),
    profileFollow: table([], 'pfl', { key: ['followerUserId', 'profileId'] }),
    memberProfilePrivacy: table([], 'mpp', { key: ['profileId'], defaults: { showDollarPnl: false, showProcessScore: false, showRuleStreak: false, showRMultiples: false, showClosedRecaps: false, recapDelayMode: 'next_session', showBrokerVerified: true } }),
    publishedTradeRecap: table([], 'ptr', { key: ['profileId', 'eventId'] }),
    publishedPlan: table([], 'ppl', { key: ['profileId', 'session'] }),
    journalStats: table([], 'jst', { key: ['profileId', 'period'], defaults: { cleanDays: 0, minorSlipDays: 0, ruleBreakDays: 0, processScorePct: null, currentCleanStreak: 0, longestCleanStreak: 0, verifiedTrades: 0, totalClosedTrades: 0 } }),
  }
  // No isolation here; withUserLock serializes per user in-process, and that is what the race tests exercise.
  db.$transaction = async (fn) => fn(db)
  return db
}
