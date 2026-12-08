/**
 * Execution history and readiness gating for scheduled jobs (P4).
 *
 * trackJob      records one attempt of a job (ScheduledJobRun): start, outcome, duration and reason. It never changes
 *               what the job does or returns; a history write that fails is logged and ignored.
 * readinessFor  reads Alpha Engine's session record and reports, for a job's declared requirements, which outputs
 *               are available for the expected session.
 * runWhenReady  bounded retries: waits for readiness up to the job's attempts, records each wait, then runs the job
 *               once or gives up with the specific missing outputs.
 */
import { AVAILABLE_STATES, JOB_GRAPH } from './jobGraph.js'

const str = (v, n = 300) => (v == null ? null : String(v).slice(0, n))

function jobStatusOf(result) {
  const s = result?.status
  if (['skipped', 'disabled', 'engine_unavailable', 'budget_blocked'].includes(s)) return 'skipped'
  if (s === 'failed' || s === 'error') return 'failed'
  return 'completed'
}

/** Record one attempt of a job around `run`; returns run's result unchanged and rethrows its error. */
export async function trackJob(prismaClient, { jobId, session = null, attempt = 1, readiness = null, now = () => new Date(), log = console }, run) {
  const startedAt = now()
  let row = null
  try {
    row = await prismaClient?.scheduledJobRun?.create?.({ data: { jobId, session, attempt, status: 'running', readiness: readiness ?? undefined, startedAt } })
  } catch (error) { log.warn?.(`[job_runs] ${jobId} history write failed: ${error.message}`) }
  const finish = async (data) => {
    if (!row?.id) return
    const finishedAt = now()
    await prismaClient.scheduledJobRun.update({ where: { id: row.id }, data: { ...data, finishedAt, durationMs: finishedAt - startedAt } })
      .catch(error => log.warn?.(`[job_runs] ${jobId} history update failed: ${error.message}`))
  }
  try {
    const result = await run()
    await finish({ status: jobStatusOf(result), reason: str(result?.reason ?? (result?.status && result.status !== 'ran' ? result.status : null)),
      details: summarize(result), ...(result?.session && !session ? { session: str(result.session, 10) } : {}) })
    return result
  } catch (error) {
    await finish({ status: 'failed', reason: str(error?.message ?? error) })
    throw error
  }
}

/** A compact, bounded summary of a job's result for the history row. */
function summarize(result) {
  if (!result || typeof result !== 'object') return undefined
  if (Array.isArray(result)) return { count: result.length }
  const out = {}
  for (const [k, v] of Object.entries(result)) {
    if (v == null || typeof v === 'function') continue
    if (Array.isArray(v)) out[k] = { count: v.length, ...(v.every(x => x && typeof x === 'object' && 'status' in x) ? { byStatus: v.reduce((a, x) => ({ ...a, [x.status]: (a[x.status] ?? 0) + 1 }), {}) } : {}) }
    else if (typeof v === 'object') {
      // Classified analyst outcomes and grading counts are the point of the research rows: keep them whole when bounded.
      if ((k === 'outcomes' || k === 'grading' || k === 'snapshots') && JSON.stringify(v).length <= 4000) out[k] = v
      else if ('status' in v) out[k] = { status: v.status, ...(v.reason ? { reason: str(v.reason, 200) } : {}) }
      else if (JSON.stringify(v).length <= 1500) out[k] = v
    }
    else out[k] = typeof v === 'string' ? str(v, 200) : v
  }
  const json = JSON.stringify(out)
  return json.length > 6000 ? { truncated: true } : out
}

/**
 * Readiness of a job's Alpha Engine requirements for the expected session.
 * { ready, session, expectedSession, available[], missing[{ output, state, reason }], engine }.
 */
export async function readinessFor(engine, jobId, expectedSession) {
  const required = JOB_GRAPH[jobId]?.requires?.alphaEngine ?? []
  if (!required.length) return { ready: true, session: expectedSession, expectedSession, available: [], missing: [], engine: 'not_required' }
  let rec
  try {
    rec = await engine.getLatestSession()
  } catch (error) {
    const state = error?.body?.status === 'initializing' || error?.statusCode === 503 ? 'initializing' : 'unreachable'
    return { ready: false, session: null, expectedSession, available: [], engine: state,
      missing: required.map(output => ({ output, state: 'unknown', reason: `Alpha Engine ${state}` })) }
  }
  const session = rec?.session ?? null
  if (!session || (expectedSession && session < expectedSession)) {
    return { ready: false, session, expectedSession, available: [], engine: 'behind',
      missing: required.map(output => ({ output, state: 'pending', reason: `Alpha Engine's latest session is ${session ?? 'none'}; expected ${expectedSession}` })) }
  }
  const outputs = rec?.readiness?.outputs
  if (!outputs) {
    // An Alpha Engine without per-output readiness (before P4): a complete session counts as ready.
    const ok = rec.status === 'complete'
    return { ready: ok, session, expectedSession, engine: 'no_readiness', available: ok ? required : [],
      missing: ok ? [] : required.map(output => ({ output, state: rec.status ?? 'unknown', reason: (rec.reasons ?? []).join('; ').slice(0, 200) || null })) }
  }
  const available = []
  const missing = []
  for (const output of required) {
    const r = outputs[output]
    if (r && AVAILABLE_STATES.includes(r.state)) available.push(output)
    else missing.push({ output, state: r?.state ?? 'unknown', reason: r?.reason ?? (r ? null : 'not reported by Alpha Engine') })
  }
  return { ready: missing.length === 0, session, expectedSession, available, missing, engine: 'ready' }
}

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Wait for a job's declared requirements, with the job's bounded retry policy, then run it once.
 * Every wait and the final outcome are recorded. Returns { status: 'ran' | 'gave_up', readiness, result? }.
 */
export async function runWhenReady({ prismaClient, engine, jobId, expectedSession, run, sleep = defaultSleep, now = () => new Date(), log = console }) {
  const policy = JOB_GRAPH[jobId]?.retry ?? { attempts: 1, intervalMinutes: 0 }
  const attempts = Math.max(1, policy.attempts ?? 1)
  let readiness = null
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    readiness = await readinessFor(engine, jobId, expectedSession)
    if (readiness.ready) {
      const result = await trackJob(prismaClient, { jobId, session: readiness.session, attempt, readiness, now, log }, () => run(readiness))
      return { status: 'ran', attempt, readiness, result }
    }
    const last = attempt === attempts
    const reason = readiness.missing.map(m => `${m.output}: ${m.state}`).join(', ').slice(0, 300)
    await prismaClient?.scheduledJobRun?.create?.({ data: {
      jobId, session: expectedSession, attempt, status: last ? 'gave_up' : 'waiting', reason, readiness,
      startedAt: now(), finishedAt: now(), durationMs: 0
    } }).catch(error => log.warn?.(`[job_runs] ${jobId} history write failed: ${error.message}`))
    log.log?.(`[job_runs] ${jobId} ${expectedSession} attempt ${attempt}/${attempts}: not ready (${reason})${last ? '; giving up' : ''}`)
    if (!last) await sleep((policy.intervalMinutes ?? 30) * 60_000)
  }
  return { status: 'gave_up', attempt: attempts, readiness }
}
