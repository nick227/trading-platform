// One effective risk profile, one loss-budget answer. "Can I add X cents of exposure?" counts realized loss,
// open-trade risk and reserved (execution) risk against the daily loss limit, wherever it is asked.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { memoryPrisma } from './support/memoryPrisma.js'
import { planFromIdea } from '../../src/v2/events.js'
import { recordFill, moveStop } from '../../src/v2/fills.js'
import { loadRiskProfile } from '../../src/v2/settings.js'
import { RISK_DEFAULTS, effectiveRiskProfile, computeRiskBudget, canAddExposure } from '../../src/v2/risk.js'
import { loadExposure } from '../../src/v2/ledger.js'
import { riskBudget } from '../../src/v2/dayView.js'

const S = '2026-12-21'
const U = 'u1'
const at = (hhmm) => new Date(`${S}T${hhmm}:00Z`)

describe('effective risk profile', () => {
  it('no saved profile: the defaults, flagged usingDefaults', async () => {
    const p = await loadRiskProfile(memoryPrisma(), U, at('14:00'))
    expect(p).toMatchObject({ ...RISK_DEFAULTS, usingDefaults: true })
  })

  it('a saved profile wins over the defaults and is not flagged', async () => {
    const db = memoryPrisma({ profiles: [{ userId: U, dailyLossLimitCents: 15_000 }] })
    const p = await loadRiskProfile(db, U, at('14:00'))
    expect(p).toMatchObject({ dailyLossLimitCents: 15_000, riskPerTradeCents: RISK_DEFAULTS.riskPerTradeCents, usingDefaults: false })
  })

  it('promoting queued changes still returns the effective profile', async () => {
    const db = memoryPrisma({ profiles: [{ userId: U, riskPerTradeCents: 5_000, pendingChanges: { riskPerTradeCents: 8_000 }, pendingEffectiveSession: '2026-12-21' }] })
    expect(await loadRiskProfile(db, U, at('14:00'))).toMatchObject({ riskPerTradeCents: 8_000, maxTradesPerDay: RISK_DEFAULTS.maxTradesPerDay, usingDefaults: false })
  })

  it('effectiveRiskProfile is idempotent and fills partial profiles', () => {
    const once = effectiveRiskProfile({ maxTradesPerDay: 5 })
    expect(once).toMatchObject({ ...RISK_DEFAULTS, maxTradesPerDay: 5, usingDefaults: false })
    expect(effectiveRiskProfile(once)).toEqual(once)
    expect(effectiveRiskProfile(effectiveRiskProfile(null))).toMatchObject({ usingDefaults: true })
  })

  it('the day view reports usingDefaults from the profile and the budget left from computeRiskBudget', () => {
    const day = { realizedPnlCents: -4_000, tradesTaken: 1 }
    expect(riskBudget(effectiveRiskProfile(null), day)).toMatchObject({ usingDefaults: true, lossBudgetLeftCents: 21_000 })
    const p = effectiveRiskProfile({ dailyLossLimitCents: 10_000 })
    expect(riskBudget(p, day)).toMatchObject({ usingDefaults: false, lossBudgetLeftCents: computeRiskBudget({ profile: p, day }).remainingLossBudgetCents })
  })
})

describe('computeRiskBudget answers "can I add X cents of exposure?"', () => {
  const held = (stop) => ({ kind: 'trade', state: 'in_trade', current: { stopPrice: stop }, fills: [{ side: 'buy', price: 100, qty: 100, filledAt: at('14:40') }] })

  it('counts realized loss, open-trade risk and reserved risk against the limit', () => {
    const b = computeRiskBudget({ profile: { dailyLossLimitCents: 25_000 }, day: { realizedPnlCents: -5_000 }, events: [held(99)], reservedCents: 6_000 })
    expect(b).toMatchObject({ remainingLossBudgetCents: 20_000, openTradeRiskCents: 10_000, reservedRiskCents: 6_000, exposureHeadroomCents: 4_000 })
    expect(canAddExposure(b, 4_000)).toMatchObject({ ok: true, headroomCents: 4_000, overCents: 0 })
    expect(canAddExposure(b, 4_001)).toMatchObject({ ok: false, overCents: 1 })
  })

  it('already over: no headroom, and nothing more fits', () => {
    const b = computeRiskBudget({ profile: { dailyLossLimitCents: 10_000 }, events: [held(99)], reservedCents: 1_000 })
    expect(b.exposureHeadroomCents).toBe(0)
    expect(canAddExposure(b, 1)).toMatchObject({ ok: false, overCents: 1_001 })
  })
})

// ── moveStop asks the same question ─────────────────────────────────────────────────────────────────────────
const idea = (id, symbol, entry, stop, goal) => ({ id, session: S, symbol, setupId: 'orb', windowStartAt: at('14:35'), windowEndAt: at('19:30'), rules: { entry, stop, goal } })

async function twoOpenTrades({ reservedCents = 0, amd = true } = {}) {
  const db = memoryPrisma({ predictions: [idea('p1', 'NVDA', 138.4, 136.9, 141.4), idea('p2', 'AMD', 160, 159, 162)] })
  const ids = []
  for (const p of ['p1', 'p2']) ids.push((await planFromIdea(db, { userId: U, predictionId: p, now: at('14:00') })).event.id)
  await recordFill(db, { userId: U, eventId: ids[0], side: 'buy', price: 138.4, now: at('14:41') }) // 66 sh, $99 at stake
  if (amd) await recordFill(db, { userId: U, eventId: ids[1], side: 'buy', price: 160, now: at('14:45') }) // 100 sh, $100 at stake
  if (reservedCents) await db.brokerOrder.create({ data: { userId: U, session: S, leg: 'entry', mode: 'shadow', reservedRiskCents: reservedCents, clientOrderId: 'c1' } })
  return { db, nvda: ids[0], amd: ids[1] }
}

describe('moveStop: widening must fit realized loss + open-trade risk + reserved risk', () => {
  it('refuses a widen that fits realized loss alone but not with the other open trade', async () => {
    const { db, nvda } = await twoOpenTrades()
    // $224.40 at stake on NVDA fits the $250 limit by realized loss alone; AMD's $100 open risk leaves only $150.
    await expect(moveStop(db, { userId: U, eventId: nvda, stopPrice: 135, confirmWiden: true }))
      .rejects.toMatchObject({ code: 'OVER_BUDGET', message: expect.stringContaining('$150.00 left') })
  })

  it('counts reserved execution risk too', async () => {
    const free = await twoOpenTrades({ amd: false })
    await expect(moveStop(free.db, { userId: U, eventId: free.nvda, stopPrice: 135, confirmWiden: true })).resolves.toMatchObject({ widened: true, lossCents: 22_440 })
    const reserved = await twoOpenTrades({ amd: false, reservedCents: 5_000 })
    await expect(moveStop(reserved.db, { userId: U, eventId: reserved.nvda, stopPrice: 135, confirmWiden: true }))
      .rejects.toMatchObject({ code: 'OVER_BUDGET', message: expect.stringContaining('$200.00 left') })
  })

  it('loadExposure builds the same budget from the database', async () => {
    const { db } = await twoOpenTrades({ reservedCents: 2_000 })
    const { profile, day, budget } = await loadExposure(db, { userId: U, session: S })
    expect(profile.usingDefaults).toBe(true)
    expect(day).toMatchObject({ tradesTaken: 2 })
    expect(budget).toMatchObject({ remainingLossBudgetCents: 25_000, openTradeRiskCents: 19_900, reservedRiskCents: 2_000, exposureHeadroomCents: 3_100 })
  })
})

describe('single source', () => {
  const files = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith('.js') ? [join(dir, f)] : []))
  const src = files(new URL('../../src/v2', import.meta.url).pathname)

  it('no inline RISK_DEFAULTS fallbacks outside risk.js', () => {
    const hits = src.filter((f) => !f.endsWith('/v2/risk.js'))
      .filter((f) => /\.\.\.RISK_DEFAULTS|\?\?\s*RISK_DEFAULTS/.test(readFileSync(f, 'utf8')))
    expect(hits).toEqual([])
  })

  it('no hard-coded default loss limit in explain.js', () => {
    expect(readFileSync(src.find((f) => f.endsWith('/v2/explain.js')), 'utf8')).not.toMatch(/25_000/)
  })
})
