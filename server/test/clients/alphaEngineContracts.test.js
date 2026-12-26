// Alpha Engine ↔ Trading Platform contracts, checked against payloads recorded from Alpha Engine's own code
// (scripts/contracts/record_alpha_engine.py). Runs in CI with no alpha-engine checkout.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import * as engine from '../../src/clients/engine.js'
import { AE_OUTPUTS, AE_VIEWS, V2_ENGINE_FETCHES, isApplicationGrade } from '../../src/clients/engineOutputs.js'
import { predictionRows, ingestOutcomes, DAYPLAN_CONTRACT, OUTCOMES_CONTRACT } from '../../src/v2/dayplanIngest.js'
import { universeEarnings, resetEarningsCache } from '../../src/v2/marketContext.js'
import { UNIVERSE } from '../../src/v2/feedState.js'
import { planSteps, lineage, conditionLabel } from '../../src/v2/suggestions.js'

const here = dirname(fileURLToPath(import.meta.url))
const fx = (name) => JSON.parse(readFileSync(resolve(here, '../fixtures/alpha-engine', name), 'utf8'))
const inventory = fx('outputs.v1.json')
const dayplan = fx('dayplan.v1.json')
const outcomes = fx('setup-outcomes.v1.json')
const earnings = fx('earnings.v1.json')

describe('output inventory (alpha-engine-outputs/v1)', () => {
  it('TP’s snapshot equals the recorded Alpha Engine inventory', () => {
    expect(AE_OUTPUTS).toEqual(inventory.outputs)
    expect([...AE_VIEWS].sort()).toEqual(inventory.views)
  })
  it('the desk’s universe and menu match Alpha Engine’s, so earnings never 422 and every plan stock is tradable', () => {
    expect([...UNIVERSE]).toEqual(inventory.daytrade_universe)
    for (const t of inventory.daytrade_menu) expect(UNIVERSE).toContain(t)
  })
  it('records how far ahead Alpha Engine’s earnings calendar looks (the desk says "None before <last covered date>")', () => {
    expect(inventory.earnings_window_days.ahead).toBeGreaterThan(0)
  })
})

describe('v2 desk fetches', () => {
  it('every fetch the desk uses is declared, with a contract and declared outputs', () => {
    for (const name of ['fetchDayplan', 'fetchSetupOutcomes', 'fetchEarnings']) {
      expect(typeof engine[name], name).toBe('function')
      const c = V2_ENGINE_FETCHES[name]
      expect(c.contract).toMatch(/^alpha-engine-[a-z-]+\/v\d+$/)
      for (const id of c.outputs) expect(AE_OUTPUTS[id], `${name} → ${id}`).toBeDefined()
    }
    expect(DAYPLAN_CONTRACT).toBe(dayplan.contract)
    expect(OUTCOMES_CONTRACT).toBe(outcomes.contract)
    expect(V2_ENGINE_FETCHES.fetchEarnings.contract).toBe(earnings.contract)
  })
  it('experimental outputs are never declared as application use (Alpha Engine status rule)', () => {
    for (const [name, c] of Object.entries(V2_ENGINE_FETCHES)) {
      if (c.use === 'application') for (const id of c.outputs) expect(isApplicationGrade(id), `${name} reads ${id}`).toBe(true)
    }
    expect(V2_ENGINE_FETCHES.fetchDayplan.use).not.toBe('application')
  })
})

describe('alpha-engine-dayplan/v1 → SetupPrediction', () => {
  const rows = predictionRows(dayplan)
  it('maps every menu item with real windows, frozen at publish time, without look-ahead', () => {
    expect(rows).toHaveLength(dayplan.tickers.reduce((n, t) => n + t.setups.length, 0))
    for (const r of rows) {
      expect(r.session).toBe(dayplan.session)
      expect(Number.isFinite(r.windowStartAt.getTime())).toBe(true)
      expect(r.windowEndAt > r.windowStartAt).toBe(true)
      expect(r.frozenAt <= r.windowStartAt).toBe(true)
      expect(r.payloadHash).toMatch(/^[0-9a-f]{64}$/)
    }
    // The plan is built only from sessions before the one it is for.
    expect(dayplan.as_of_session < dayplan.session).toBe(true)
    for (const t of dayplan.tickers) for (const s of t.setups) {
      expect(s.evidence.backtest.evidence_kind).toBe('backtest')
      expect(s.evidence.forward.evidence_kind).toBe('forward')
      expect(s.evidence.backtest.validated).toBe(false) // only forward results can validate
    }
  })
  it('a Morning Breakout has no prices until the opening range exists; yesterday’s-high has its price', () => {
    const orb = rows.find((r) => r.setupId === 'orb')
    const pd = rows.find((r) => r.setupId === 'pd_reclaim')
    expect(orb.rules).toMatchObject({ entry: null, stop: null, goal: null })
    expect(pd.rules.entry).toBeGreaterThan(0)
    expect(pd.rules.stop).toBeLessThan(pd.rules.entry)
  })
  it('the desk renders every recorded setup without inventing a number', () => {
    for (const r of rows) {
      const text = [conditionLabel(r), ...planSteps(r, {}, { riskCents: 10_000 }).steps.map((s) => s.text), ...lineage(r, {}).map((l) => l.text)].join(' ')
      expect(text).not.toMatch(/NaN|undefined|null|Infinity/)
      if (r.rules.entry == null) expect(planSteps(r, {}).steps.find((s) => s.label === 'If').text).not.toMatch(/\$\d/)
    }
  })
  it('refuses any other contract version', () => {
    expect(() => predictionRows({ ...dayplan, contract: 'alpha-engine-dayplan/v2' })).toThrow(/Unsupported day plan contract/)
  })
})

describe('alpha-engine-setup-outcomes/v1 → SetupOutcome', () => {
  it('writes one row per outcome and never invents an entry for a trade that did not fill', async () => {
    const writes = []
    const prisma = { setupOutcome: { upsert: async (q) => { writes.push(q); return q.create } } }
    await ingestOutcomes(prisma, { session: outcomes.session, fetchOutcomes: async () => outcomes })
    expect(writes).toHaveLength(outcomes.outcomes.length)
    for (const w of writes) {
      const o = outcomes.outcomes.find((x) => x.prediction_id === w.create.predictionId)
      if (o.fill == null) expect(w.create.entryPrice).toBeNull()
      expect(['goal', 'stopped', 'closed_out', 'not_triggered', 'invalid']).toContain(w.create.result)
    }
  })
  it('refuses any other contract version', async () => {
    await expect(ingestOutcomes({}, { session: 's', fetchOutcomes: async () => ({ ...outcomes, contract: 'x/v2' }) })).rejects.toThrow(/Unsupported outcomes contract/)
  })
})

describe('alpha-engine-earnings/v1', () => {
  it('reads dates only for universe symbols and keeps the fetch time', async () => {
    resetEarningsCache()
    const res = await universeEarnings({ fetchEarnings: async () => earnings, log: { warn() {} } })
    expect(res.fetchedAt).toBe(earnings.fetched_at)
    expect(res.windowTo).toBe(earnings.window[1])
    expect(res.items.map((i) => i.symbol).sort()).toEqual(['AAPL', 'NVDA'])
    for (const i of res.items) expect(UNIVERSE).toContain(i.symbol)
    resetEarningsCache()
  })
  it('an unknown version is treated as unavailable, never parsed', async () => {
    resetEarningsCache()
    expect(await universeEarnings({ fetchEarnings: async () => ({ ...earnings, contract: 'alpha-engine-earnings/v2' }), log: { warn() {} } })).toBeNull()
    resetEarningsCache()
  })
})
