// Slice D: Alpha Engine's day plan (alpha-engine-dayplan/v1) → SetupPrediction, and its forward outcomes
// (alpha-engine-setup-outcomes/v1) → SetupOutcome. Predictions are written once and never updated (blueprint §6);
// unknown contract versions are refused. Opt-in: V2_DAYPLAN_INGEST_ENABLED=true (API process).
import { createHash } from 'node:crypto'
import { V2_ENGINE_FETCHES } from '../clients/engineOutputs.js'

export const DAYPLAN_CONTRACT = V2_ENGINE_FETCHES.fetchDayplan.contract
export const OUTCOMES_CONTRACT = V2_ENGINE_FETCHES.fetchSetupOutcomes.contract
const RESULT = { goal: 'goal', stopped: 'stopped', closed_out: 'closed_out', not_triggered: 'not_triggered', invalid: 'invalid' }

const price = (leg) => (leg && leg.price != null ? Number(leg.price) : null)

/** One SetupPrediction row per menu item. Pure. */
export function predictionRows(plan, { now = new Date() } = {}) {
  if (plan?.contract !== DAYPLAN_CONTRACT) throw new Error(`Unsupported day plan contract: ${plan?.contract ?? 'none'}`)
  const publishedAt = new Date(plan.generated_at)
  const rows = []
  for (const t of plan.tickers ?? []) {
    const lv = t.static_levels ?? {}
    for (const s of t.setups ?? []) {
      const windowStartAt = new Date(s.window_start)
      const payload = { session: plan.session, ticker: t.ticker, setup: s, static_levels: lv }
      rows.push({
        id: s.prediction_id, session: plan.session, symbol: t.ticker, setupId: s.setup_id, setupVersion: s.version,
        side: s.side ?? 'long', windowStartAt, windowEndAt: new Date(s.window_end),
        rules: { entry: price(s.rules?.entry), stop: price(s.rules?.stop), goal: price(s.rules?.goal), spec: s.rules },
        staticLevels: { prevHigh: lv.prev_high, prevLow: lv.prev_low, prevClose: lv.prev_close, typicalRange: lv.typical_range, typicalSessions: lv.typical_sessions },
        evidence: s.evidence ?? null,
        source: 'live', publishedAt,
        frozenAt: new Date(Math.min(publishedAt.getTime(), windowStartAt.getTime())),
        payloadHash: createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
      })
    }
  }
  return rows
}

/** Writes the session's plan once. Rows that already exist are left alone (frozen). */
export async function ingestDayplan(prisma, { session, fetchPlan, now = new Date() }) {
  const plan = await fetchPlan(session)
  if (!plan) return { session, state: 'no_plan' }
  const rows = predictionRows(plan, { now })
  const existing = new Set((await prisma.setupPrediction.findMany({ where: { session }, select: { id: true } })).map((r) => r.id))
  const fresh = rows.filter((r) => !existing.has(r.id))
  if (fresh.length) await prisma.setupPrediction.createMany({ data: fresh, skipDuplicates: true })
  return { session, state: 'ingested', created: fresh.length, kept: rows.length - fresh.length, current: plan.freshness?.is_current ?? null }
}

export async function ingestOutcomes(prisma, { session, fetchOutcomes, now = new Date() }) {
  const res = await fetchOutcomes(session)
  if (res?.contract !== OUTCOMES_CONTRACT) throw new Error(`Unsupported outcomes contract: ${res?.contract ?? 'none'}`)
  let written = 0
  for (const o of res.outcomes ?? []) {
    const data = {
      // A setup that never triggered has a planned entry but no fill: store no entry price for it.
      triggeredAt: o.triggered_at ? new Date(o.triggered_at) : null, entryPrice: o.fill ?? (o.triggered_at ? o.entry ?? null : null), exitPrice: o.exit ?? null,
      rMultiple: o.r ?? null, result: RESULT[o.result] ?? o.result, scoredAt: o.scored_at ? new Date(o.scored_at) : now,
    }
    await prisma.setupOutcome.upsert({
      where: { predictionId_basis: { predictionId: o.prediction_id, basis: 'sip_official' } },
      create: { predictionId: o.prediction_id, basis: 'sip_official', ...data }, update: data,
    })
    written += 1
  }
  return { session, state: 'ingested', outcomes: written }
}

const DAY_MS = 86_400_000
function sessionOnOrAfter(day, isTradingDay) {
  let t = Date.parse(`${day}T12:00:00Z`)
  for (let i = 0; i < 10; i += 1, t += DAY_MS) {
    const s = new Date(t).toISOString().slice(0, 10)
    if (isTradingDay(s)) return s
  }
  return null
}
const etMinutes = (now) => {
  const [h, m] = now.toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false }).split(':').map(Number)
  return h * 60 + m
}
const etDate = (now) => now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' })

/** One step: plans for today and the next session; outcomes for today after 16:30 ET and for the last session. */
export async function ingestTick(prisma, { now = new Date(), fetchPlan, fetchOutcomes, isTradingDay, previousSession, log = console }) {
  const today = etDate(now)
  const tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + DAY_MS).toISOString().slice(0, 10)
  const plans = [...new Set([sessionOnOrAfter(today, isTradingDay), sessionOnOrAfter(tomorrow, isTradingDay)].filter(Boolean))]
  const out = []
  for (const session of plans) {
    try { out.push(await ingestDayplan(prisma, { session, fetchPlan, now })) } catch (err) { log.error?.({ session, err: String(err?.message ?? err) }, 'v2_dayplan_ingest_failed'); out.push({ session, state: 'failed' }) }
  }
  const scoreSessions = [previousSession(today)]
  if (isTradingDay(today) && etMinutes(now) >= 16 * 60 + 30) scoreSessions.push(today)
  for (const session of scoreSessions.filter(Boolean)) {
    const have = await prisma.setupPrediction.count({ where: { session } })
    if (!have) continue
    const scored = await prisma.setupOutcome.count({ where: { basis: 'sip_official', predictionId: { startsWith: `dp1:${session}:` } } })
    if (scored >= have) continue
    try { out.push(await ingestOutcomes(prisma, { session, fetchOutcomes, now })) } catch (err) { log.error?.({ session, err: String(err?.message ?? err) }, 'v2_outcomes_ingest_failed') }
  }
  return out
}

export function startDayplanIngest({ prisma, fetchPlan, fetchOutcomes, isTradingDay, previousSession, log = console, everyMs = 5 * 60_000 }) {
  const run = () => ingestTick(prisma, { fetchPlan, fetchOutcomes, isTradingDay, previousSession, log })
    .then((r) => { const did = r.filter((x) => x.created || x.outcomes); if (did.length) log.info?.({ did }, 'v2_dayplan_ingest') })
    .catch((err) => log.error?.({ err: String(err?.message ?? err) }, 'v2_dayplan_ingest_failed'))
  run()
  const t = setInterval(run, everyMs)
  return () => clearInterval(t)
}
