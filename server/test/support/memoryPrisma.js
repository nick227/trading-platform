import { readFileSync } from 'node:fs'
import { AsyncLocalStorage } from 'node:async_hooks'
// Minimal in-memory Prisma stand-in for deterministic runtime tests.
// Supports the query shapes used by the order worker, eligibility checks, accounting,
// and the emergency stop: equality/null, in, not, gt/gte/lt/lte, OR, increment,
// orderBy, single-column @unique constraints (P2002), and $transaction (callback form rolls back on throw; array form sequential).
// updateMany matches and writes synchronously, so a conditional updateMany is atomic
// with respect to other in-flight async callers — like a row-level conditional UPDATE.

function clone(v) {
  return v === undefined ? undefined : structuredClone(v)
}

function cmp(a, b) {
  if (a instanceof Date || b instanceof Date) return new Date(a).getTime() - new Date(b).getTime()
  if (typeof a === 'bigint' || typeof b === 'bigint') {
    const ba = BigInt(a), bb = BigInt(b)
    return ba < bb ? -1 : ba > bb ? 1 : 0
  }
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b))
}

function matchValue(actual, cond) {
  if (cond === null) return actual === null || actual === undefined
  if (cond instanceof Date) return actual != null && cmp(actual, cond) === 0
  if (typeof cond === 'object' && !Array.isArray(cond)) {
    for (const [op, v] of Object.entries(cond)) {
      if (op === 'in') { if (!v.includes(actual)) return false }
      else if (op === 'notIn') { if (v.includes(actual)) return false }
      else if (op === 'not') { if (v !== null && typeof v === 'object' && !(v instanceof Date) ? matchValue(actual, v) : (v === null ? actual == null : actual === v)) return false }
      else if (op === 'gt') { if (actual == null || cmp(actual, v) <= 0) return false }
      else if (op === 'startsWith') { if (typeof actual !== 'string' || !actual.startsWith(v)) return false }
      else if (op === 'gte') { if (actual == null || cmp(actual, v) < 0) return false }
      else if (op === 'lt') { if (actual == null || cmp(actual, v) >= 0) return false }
      else if (op === 'lte') { if (actual == null || cmp(actual, v) > 0) return false }
      else if (op === 'equals') { if (actual !== v) return false }
      else throw new Error(`memoryPrisma: unsupported operator ${op}`)
    }
    return true
  }
  return actual === cond
}

export function matches(row, where = {}) {
  for (const [key, cond] of Object.entries(where)) {
    if (cond === undefined) continue
    if (key === 'symbol_session_modelVersion' || key === 'botId_evaluationKind_session_symbolScope') { if (!matches(row, cond)) return false; continue }
    if (key === 'OR') { if (!cond.some((w) => matches(row, w))) return false; continue }
    if (key === 'AND') { if (!cond.every((w) => matches(row, w))) return false; continue }
    if (key === 'NOT') { if (matches(row, cond)) return false; continue }
    if (!matchValue(row[key], cond)) return false
  }
  return true
}

function applyData(row, data) {
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue
    if (v && typeof v === 'object' && !(v instanceof Date) && 'increment' in v) row[k] = (row[k] ?? 0) + v.increment
    else row[k] = clone(v)
  }
  row.updatedAt = new Date()
}

function sortRows(rows, orderBy) {
  if (!orderBy) return rows
  const keys = (Array.isArray(orderBy) ? orderBy : [orderBy]).flatMap((o) => Object.entries(o))
  return rows.sort((a, b) => {
    for (const [k, dir] of keys) {
      const av = a[k], bv = b[k]
      if (av == null && bv == null) continue
      if (av == null) return -1
      if (bv == null) return 1
      const c = cmp(av, bv)
      if (c !== 0) return dir === 'desc' ? -c : c
    }
    return 0
  })
}

const DEFAULTS = {
  execution: () => ({
    status: 'queued', attempts: 0, lockedAt: null, lockedBy: null, brokerOrderId: null, brokerStatus: null,
    submittedAt: null, submitAttemptedAt: null, lastBrokerSyncAt: null, filledAt: null, filledPrice: null,
    filledQuantity: null, cancelReason: null, cancelRequestedAt: null, cancelRequestedBy: null,
    cancelRequestReason: null, activeIntentKey: null, botId: null, commission: 0, fees: 0, pnl: 0, origin: 'manual', version: 0
  }),
  portfolio: () => ({
    accountKind: 'custom', environment: 'internal_sim', brokerConnectionId: null, status: 'active', cashBalance: 0, totalValue: 0
  }),
  brokerConnection: () => ({
    provider: 'alpaca', environment: 'alpaca_paper', keyVersion: 1, status: 'active', lastVerifiedAt: null, disconnectedAt: null
  }),
  bot: () => ({ enabled: true, deletedAt: null, config: {} }),
  botRule: () => ({ enabled: true, config: {} }),
  user: () => ({ role: 'user' }),
  publicProfile: () => ({ status: 'active', visibility: 'private', revision: 1, broadcasting: false, broadcastingSince: null }),
}

// Single-column @unique constraints from schema.prisma (NULLs never conflict, as in MySQL).
const UNIQUE = {
  execution: ['clientOrderId', 'activeIntentKey', 'brokerOrderId'],
  backtestRun: ['activeKey'],
  portfolioCashEntry: ['externalActivityId'],
  positionLot: ['openExecutionId', 'externalPositionKey'],
  tradeIntentRecord: ['executionId'],
  portfolioCapitalReservation: ['intentId', 'executionId'],
  publicProfile: ['handle', 'primaryOwnerKey'],
  defaultPaperPortfolio: ['userId'],
  strategyEvidence: [],
  researchLedgerEntry: ['naturalKey'],
}

function assertUnique(name, all, candidate, self = null) {
  for (const col of UNIQUE[name] ?? []) {
    const v = candidate[col]
    if (v == null) continue
    if (all.some((r) => r !== self && r[col] === v)) {
      const err = new Error(`memoryPrisma: Unique constraint failed on ${name}.${col}`)
      err.code = 'P2002'
      err.meta = { target: [col] }
      throw err
    }
  }
}

function model(store, name) {
  const rows = () => store[name] ?? (store[name] = [])
  const withInclude = (row, include) => {
    if (!row) return null
    const copy = clone(row)
    if (include?.portfolio && copy.portfolioId) {
      copy.portfolio = clone((store.portfolio ?? []).find((p) => p.id === copy.portfolioId) ?? null)
    }
    if (include?.profile && copy.profileId) {
      copy.profile = clone((store.publicProfile ?? []).find((p) => p.id === copy.profileId) ?? null)
    }
    return copy
  }
  return {
    async findUnique({ where, include }) {
      return withInclude(rows().find((r) => matches(r, where)) ?? null, include)
    },
    async findFirst({ where, orderBy, include } = {}) {
      return withInclude(sortRows(rows().filter((r) => matches(r, where)), orderBy)[0] ?? null, include)
    },
    async findMany({ where, orderBy, take, skip, include } = {}) {
      const out = sortRows(rows().filter((r) => matches(r, where)), orderBy)
      const start = skip || 0
      const sliced = take !== undefined ? out.slice(start, start + take) : out.slice(start)
      return include ? sliced.map((r) => withInclude(r, include)) : clone(sliced)
    },
    async count({ where } = {}) {
      return rows().filter((r) => matches(r, where)).length
    },
    async create({ data }) {
      const now = new Date()
      const row = { ...(DEFAULTS[name]?.() ?? {}), createdAt: now, updatedAt: now, ...clone(data) }
      if (!row.id) row.id = `${name}_${rows().length + 1}`
      assertUnique(name, rows(), row)
      rows().push(row)
      return clone(row)
    },
    async createMany({ data }) {
      const items = Array.isArray(data) ? data : [data]
      for (const item of items) await this.create({ data: item })
      return { count: items.length }
    },
    async update({ where, data }) {
      const row = rows().find((r) => matches(r, where))
      if (!row) {
        const err = new Error(`memoryPrisma: ${name} not found`)
        err.code = 'P2025'
        throw err
      }
      const next = structuredClone(row)
      applyData(next, data)
      assertUnique(name, rows(), next, row)
      applyData(row, data)
      return clone(row)
    },
    async updateMany({ where, data }) {
      const hit = rows().filter((r) => matches(r, where))
      for (const row of hit) {
        const next = structuredClone(row)
        applyData(next, data)
        assertUnique(name, rows(), next, row)
      }
      for (const row of hit) applyData(row, data)
      return { count: hit.length }
    },
    async upsert({ where, create, update }) {
      const row = rows().find((r) => matches(r, where))
      if (row) {
        const next = structuredClone(row)
        applyData(next, update)
        assertUnique(name, rows(), next, row)
        applyData(row, update)
        return clone(row)
      }
      return this.create({ data: create })
    },
    async delete({ where }) {
      const i = rows().findIndex((r) => matches(r, where))
      return clone(rows().splice(i, 1)[0])
    },
    async deleteMany({ where } = {}) {
      const hit = rows().filter((r) => matches(r, where))
      for (const row of hit) {
        const idx = rows().indexOf(row)
        if (idx !== -1) rows().splice(idx, 1)
      }
      return { count: hit.length }
    },
  }
}

const BOT_EVENT_TYPES = new Set(
  readFileSync(new URL('../../prisma/schema.prisma', import.meta.url), 'utf8').match(/enum BotEventType \{([^}]*)\}/)[1].split(/\s+/).filter(Boolean)
)

export function createMemoryPrisma() {
  const store = {}
  const txContext = new AsyncLocalStorage()
  let txQueue = Promise.resolve()
  const client = { _store: store, $queryRaw: async strings => String(strings).includes('UTC_TIMESTAMP') ? [{ at: new Date() }] : [] }
  for (const name of ['execution', 'executionAudit', 'bot', 'botRule', 'botEvent', 'botEvaluation', 'user', 'portfolio', 'brokerAccount', 'botTemplate', 'backtestRun', 'strategyVersion', 'strategyEvidence', 'workerStatus', 'subscription', 'fill', 'adminAuditLog', 'portfolioCapitalReservation', 'tradeIntentRecord', 'portfolioCashEntry', 'positionLot', 'simulationSymbol', 'simulationObservation', 'publicProfile', 'defaultPaperPortfolio', 'personalitySync', 'researchPartner', 'publishedAgentSnapshot', 'publicResearchPublication', 'researchSession', 'researchLedgerEntry', 'researchLedgerRevision', 'researchLedgerEvidence', 'researchLedgerLink', 'researchRun', 'aiUsageBucket', 'aiUsageCall', 'researchMandateVersion']) {
    client[name] = model(store, name)
  }
  // BotEvent.type is a closed database enum: MySQL/Prisma reject other values, so this store does too.
  const eventModel = client.botEvent
  const checkType = (t) => {
    const values = t && typeof t === 'object' ? [t.equals, ...(t.in ?? []), ...(t.notIn ?? []), t.not].filter((v) => v !== undefined) : [t]
    for (const v of values) if (v !== undefined && !BOT_EVENT_TYPES.has(v)) throw new Error(`Invalid value for argument \`type\`. Expected BotEventType. (got ${v})`)
  }
  client.botEvent = new Proxy(eventModel, { get(target, key) {
    const fn = target[key]
    if (typeof fn !== 'function') return fn
    return (args = {}) => {
      if (args.data) for (const d of [args.data].flat()) checkType(d.type)
      if (args.where?.type !== undefined) checkType(args.where.type)
      return fn.call(target, args)
    }
  } })
  client.$transaction = async (arg) => {
    if (Array.isArray(arg)) {
      const out = []
      for (const p of arg) out.push(await p)
      return out
    }
    // Nested transactions join the outer one (one snapshot, one rollback).
    if (txContext.getStore()) return arg(client)
    // Interactive transactions run one at a time, like MySQL row locks. Overlapping
    // snapshot/restore would let one transaction's rollback erase another's committed writes.
    const run = txQueue.then(() => txContext.run(true, async () => {
      const snapshot = structuredClone(store)
      try {
        return await arg(client)
      } catch (err) {
        for (const k of Object.keys(store)) delete store[k]
        Object.assign(store, snapshot)
        throw err
      }
    }))
    txQueue = run.catch(() => {})
    return run
  }
  client.$disconnect = async () => {}
  client.reset = () => { for (const k of Object.keys(store)) delete store[k] }

  return new Proxy(client, {
    get(target, prop) {
      if (prop in target) return target[prop]
      if (typeof prop === 'string' && !prop.startsWith('$') && !prop.startsWith('_')) {
        return (target[prop] = model(store, prop))
      }
      return target[prop]
    }
  })
}
