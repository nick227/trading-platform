/**
 * Observed Alpha Engine consumption (P4): counts the reads Trading Platform actually makes, per UTC day, process,
 * client method and outcome, and flushes them to EngineReadDay.
 *
 * This is the observed side of utilization. The declared side is clients/engineOutputs.js (what each method reads)
 * and jobs/jobGraph.js (what each job requires). Only the outermost client call is counted, so a method that calls
 * another is one read. Counting never changes a call's result or error.
 */
import { AsyncLocalStorage } from 'node:async_hooks'

const counts = new Map() // `${day}|${method}|${outcome}` → { n, lastAt }
const inCall = new AsyncLocalStorage()
const MAX_KEYS = 2000
let flushTimer = null
let processName = 'api'

const utcDay = (d = new Date()) => d.toISOString().slice(0, 10)
// ok; not_found: Alpha Engine answered 404 (e.g. a symbol it does not cover), which is coverage, not a failure;
// error: anything else (unreachable, 5xx, auth, bad request).
const OUTCOMES = new Set(['ok', 'not_found', 'error'])
export const readOutcomeOf = error => (error?.statusCode === 404 ? 'not_found' : 'error')

export function recordEngineRead(method, outcome, at = new Date()) {
  const key = `${utcDay(at)}|${method}|${OUTCOMES.has(outcome) ? outcome : 'error'}`
  const hit = counts.get(key)
  if (hit) { hit.n += 1; hit.lastAt = at; return }
  if (counts.size >= MAX_KEYS) return
  counts.set(key, { n: 1, lastAt: at })
}

/** Wrap every function property of a client so each outermost call is counted. Returns the same object. */
export function meterClient(client) {
  for (const [name, fn] of Object.entries(client)) {
    if (typeof fn !== 'function' || fn.__metered) continue
    const wrapped = function (...args) {
      if (inCall.getStore()) return fn.apply(this, args)
      return inCall.run(true, async () => {
        try {
          const out = await fn.apply(this, args)
          recordEngineRead(name, 'ok')
          return out
        } catch (error) {
          recordEngineRead(name, readOutcomeOf(error))
          throw error
        }
      })
    }
    wrapped.__metered = true
    client[name] = wrapped
  }
  return client
}

export function pendingEngineReads() {
  return [...counts.entries()].map(([key, v]) => {
    const [day, method, outcome] = key.split('|')
    return { day, method, outcome, count: v.n, lastAt: v.lastAt }
  })
}

/** Write accumulated counts (increment) and clear them. Failed rows stay for the next flush. */
export async function flushEngineReads(prismaClient, { process: proc = processName } = {}) {
  const rows = pendingEngineReads()
  counts.clear()
  let written = 0
  for (const r of rows) {
    try {
      await prismaClient.engineReadDay.upsert({
        where: { day_process_method_outcome: { day: r.day, process: proc, method: r.method, outcome: r.outcome } },
        create: { day: r.day, process: proc, method: r.method, outcome: r.outcome, count: r.count, lastAt: r.lastAt },
        update: { count: { increment: r.count }, lastAt: r.lastAt }
      })
      written += 1
    } catch {
      const key = `${r.day}|${r.method}|${r.outcome}`
      const hit = counts.get(key)
      counts.set(key, { n: (hit?.n ?? 0) + r.count, lastAt: hit?.lastAt ?? r.lastAt })
    }
  }
  return written
}

/** Flush every `intervalMs` (default 5 minutes) for this process ('api' or 'worker'). */
export function startEngineReadMeter(prismaClient, { process: proc = 'api', intervalMs = 5 * 60_000 } = {}) {
  processName = proc
  if (flushTimer || !prismaClient?.engineReadDay) return
  flushTimer = setInterval(() => { flushEngineReads(prismaClient).catch(() => {}) }, intervalMs)
  flushTimer.unref?.()
}

export function resetEngineReadMeter() {
  counts.clear()
  if (flushTimer) clearInterval(flushTimer)
  flushTimer = null
}
