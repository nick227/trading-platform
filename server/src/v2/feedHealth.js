// L7 price-worker health check. The worker self-reports its slot allocation every heartbeat
// (WorkerStatus.health.v2Slots); this check reads that and MarketFeedState and asserts, during regular hours:
//   1. a worker heartbeat is fresh and its v2 IEX stream is connected and authenticated
//   2. the core 10 are streamed (in the allocation, feed 'iex') and not STALE / NO FEED
//   3. dynamic slots ≤ 20 and total streamed ≤ 30
//   4. every overflow symbol is polled (feed 'poll', refreshed within ~3 polls) and the poller itself is polling
// The scheduled job records a pass/fail summary in ScheduledJobRun ('v2_feed_health'). Read-only otherwise.
import { classifyFeed, UNIVERSE } from './feedState.js'
import { simulationSession, simulationSessionDateAt } from '../execution/simulation/calendar.js'

export const FEED_HEALTH_JOB = 'v2_feed_health'
export const LIMITS = Object.freeze({ streamSlots: 30, dynamicSlots: 20, heartbeatMaxAgeMs: 120_000, slotsMaxAgeMs: 120_000, pollMaxAgeMs: 45_000 })

const age = (now, t) => (t ? now.getTime() - new Date(t).getTime() : Infinity)

/** The freshest worker that reports a v2 feed, else the freshest worker. */
export function pickWorker(workers = []) {
  const sorted = [...workers].sort((a, b) => new Date(b.lastSeen) - new Date(a.lastSeen))
  return sorted.find((w) => w.health?.v2Feed) ?? sorted[0] ?? null
}

/** Pure: evaluate one snapshot. Returns { status: 'pass' | 'fail', checks[], counts, anomalies[] }. */
export function evaluateFeedHealth({ now = new Date(), worker = null, feedRows = [], core = UNIVERSE }) {
  const checks = []
  const add = (id, ok, detail) => checks.push({ id, ok: Boolean(ok), detail })
  const h = worker?.health ?? {}
  const slots = h.v2Slots ?? null
  const rows = new Map(feedRows.map((r) => [r.symbol, r]))

  const hbAge = age(now, worker?.lastSeen)
  add('worker_heartbeat', hbAge <= LIMITS.heartbeatMaxAgeMs, worker ? `last heartbeat ${Math.round(hbAge / 1000)} s ago` : 'no worker heartbeat recorded')
  const ws = h.v2Feed ?? null
  add('iex_stream', ws?.connected && ws?.authenticated,
    ws ? `connected ${Boolean(ws.connected)}, authenticated ${Boolean(ws.authenticated)}${ws.lastError ? `, last error: ${ws.lastError}` : ''}` : `v2 live feed ${h.v2LiveFeed ?? 'not reported'}`)
  add('slot_report', slots && age(now, slots.at) <= LIMITS.slotsMaxAgeMs, slots ? `allocation reported ${Math.round(age(now, slots.at) / 1000)} s ago` : 'no slot allocation reported')

  const streamed = new Set((slots?.stream ?? []).map((s) => s.symbol))
  const coreRows = core.map((symbol) => {
    const r = rows.get(symbol) ?? null
    const { state } = classifyFeed(r, now.getTime())
    return { symbol, state, inStream: streamed.has(symbol), feed: r?.feed ?? null }
  })
  const coreBad = coreRows.filter((c) => !c.inStream || c.feed !== 'iex' || c.state === 'STALE' || c.state === 'NO_FEED')
  const coreLive = coreRows.filter((c) => c.state === 'LIVE').length
  add('core_streaming', coreBad.length === 0,
    coreBad.length ? `not streaming: ${coreBad.map((c) => `${c.symbol} ${!c.inStream ? 'no slot' : c.feed !== 'iex' ? `feed ${c.feed ?? 'none'}` : c.state}`).join(', ')}` : `all ${core.length} streaming (${coreLive} LIVE, ${core.length - coreLive} DELAYED ≤60 s)`)

  const dynamicUsed = slots?.dynamicUsed ?? (slots?.stream ?? []).filter((s) => s.tier === 'dynamic').length
  const total = (slots?.stream ?? []).length
  add('slot_budget', slots && dynamicUsed <= LIMITS.dynamicSlots && total <= LIMITS.streamSlots, slots ? `${total} / ${LIMITS.streamSlots} streamed · ${dynamicUsed} / ${LIMITS.dynamicSlots} dynamic` : 'no allocation')

  const overflow = (slots?.poll ?? []).map((s) => s.symbol)
  const poller = h.v2Poller ?? null
  const badPoll = overflow.filter((symbol) => { const r = rows.get(symbol); return !r || r.feed !== 'poll' || age(now, r.updatedAt) > LIMITS.pollMaxAgeMs * 1.4 })
  const pollerOk = !overflow.length || (poller && age(now, poller.lastPollAt) <= LIMITS.pollMaxAgeMs)
  add('overflow_polled', pollerOk && badPoll.length === 0,
    !overflow.length ? 'no overflow symbols' : !pollerOk ? `poller last polled ${poller?.lastPollAt ?? 'never'}${poller?.lastError ? ` (${poller.lastError})` : ''}` : badPoll.length ? `not refreshed: ${badPoll.join(', ')}` : `${overflow.length} polled every 15 s (DELAYED)`)

  const anomalies = checks.filter((c) => !c.ok).map((c) => `${c.id}: ${c.detail}`)
  return {
    status: anomalies.length ? 'fail' : 'pass', checks, anomalies,
    counts: { corePinned: slots?.corePinned ?? 0, coreLive, dynamicUsed, overflowCount: overflow.length, streamed: total, limit: LIMITS.streamSlots },
    lastWsOkAt: worker?.lastWsOkAt ?? null, lastRestOkAt: worker?.lastRestOkAt ?? null, workerId: worker?.id ?? null,
  }
}

async function snapshot(prisma) {
  const [workers, feedRows] = await Promise.all([prisma.workerStatus.findMany(), prisma.marketFeedState.findMany()])
  return { worker: pickWorker(workers), feedRows }
}

/** During regular hours only (Eastern calendar); outside them the check is skipped, never failed. */
export function marketHours(now = new Date()) {
  const cal = simulationSession(simulationSessionDateAt(now))
  return Boolean(cal && now >= new Date(cal.openAt) && now < new Date(cal.closeAt))
}

/** The scheduled job body: returns a trackJob-friendly result ('failed' status when any check fails). */
export async function runFeedHealthCheck(prisma, { now = new Date(), log = console } = {}) {
  const session = simulationSessionDateAt(now)
  if (!marketHours(now)) return { status: 'skipped', reason: 'outside regular hours', session }
  const r = evaluateFeedHealth({ now, ...(await snapshot(prisma)) })
  if (r.status === 'fail') log.warn?.({ anomalies: r.anomalies, counts: r.counts }, 'v2_feed_health_failed')
  else log.info?.({ counts: r.counts }, 'v2_feed_health_passed')
  return {
    status: r.status === 'pass' ? 'ran' : 'failed', session,
    reason: r.status === 'pass' ? null : r.anomalies.join(' · ').slice(0, 300),
    result: r.status, counts: r.counts, checks: Object.fromEntries(r.checks.map((c) => [c.id, { ok: c.ok, detail: String(c.detail).slice(0, 160) }])), lastWsOkAt: r.lastWsOkAt, lastRestOkAt: r.lastRestOkAt,
  }
}

/** When the job runs: 10 min after the open and 10 min before the close (half days included), Eastern. */
export function checkTimesFor(session) {
  const cal = simulationSession(session)
  if (!cal) return []
  return [new Date(Date.parse(cal.openAt) + 10 * 60_000), new Date(Date.parse(cal.closeAt) - 10 * 60_000)]
}

/** Is `now` one of the session's check times (± 3 min)? The cron fires on candidate minutes; this picks the real ones. */
export function isCheckTime(now = new Date()) {
  return checkTimesFor(simulationSessionDateAt(now)).some((t) => Math.abs(now.getTime() - t.getTime()) <= 3 * 60_000)
}

/** Live view for /status and /admin: the current evaluation plus the latest recorded runs. */
export async function feedHealthView(prisma, { now = new Date(), runs = 5 } = {}) {
  const snap = await snapshot(prisma)
  const live = evaluateFeedHealth({ now, ...snap })
  const recent = prisma.scheduledJobRun?.findMany
    ? await prisma.scheduledJobRun.findMany({ where: { jobId: FEED_HEALTH_JOB }, orderBy: { startedAt: 'desc' }, take: runs })
    : []
  const slots = snap.worker?.health?.v2Slots ?? null
  const rows = new Map(snap.feedRows.map((r) => [r.symbol, r]))
  const symbols = [...(slots?.stream ?? []), ...(slots?.poll ?? [])].map((s) => ({
    symbol: s.symbol, tier: s.tier, priorityReason: s.reason, feedState: classifyFeed(rows.get(s.symbol) ?? null, now.getTime()).state,
  }))
  return {
    marketOpen: marketHours(now), live,
    iexSlots: { used: slots?.stream?.length ?? 0, limit: LIMITS.streamSlots, corePinned: slots?.corePinned ?? 0, dynamicUsed: slots?.dynamicUsed ?? 0, overflowCount: slots?.overflowCount ?? 0, symbols },
    runs: recent.map((r) => ({ status: r.status, reason: r.reason, session: r.session, startedAt: r.startedAt, result: r.details?.result ?? null, counts: r.details?.counts ?? null })),
  }
}
