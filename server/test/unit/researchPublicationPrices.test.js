import { describe, it, expect, beforeEach } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { ensureStandingObjectives, createEntry, recordEvidence, linkEntries, getPublication } from '../../src/services/researchLedger/index.js'
import { publicationPrices } from '../../src/services/researchLedger/publicationPrices.js'

let db
beforeEach(async () => {
  db = createMemoryPrisma()
  await ensureStandingObjectives({ prismaClient: db, now: new Date('2026-12-04T20:00:00Z'), log: { log() {}, warn() {} } })
  for (const h of ['adrian', 'maya']) {
    await db.publicProfile.create({ data: { id: `p_${h}`, handle: h, displayName: h, profileKind: 'platform_personality', status: 'active', visibility: h === 'maya' ? 'private' : 'public', ownerUserId: `u_${h}` } })
  }
})
async function finding(owner, symbol, session = '2026-11-20') {
  const [objective] = await db.researchLedgerEntry.findMany({ where: { ownerId: owner, kind: 'objective' } })
  return (await createEntry({ ownerKind: 'platform_agent', ownerId: owner, kind: 'finding', status: 'published', session, parentId: objective.id, title: `${symbol} move size`, symbol,
    body: { claim: 'Claim.', basis: 'Basis.', limitations: ['Not a forecast.'], evidenceRefs: ['x'] } }, { prismaClient: db })).entry
}
const bars = Array.from({ length: 30 }, (_, i) => { const d = new Date(Date.UTC(2026, 10, 1 + i)); return [d.toISOString().slice(0, 10), 1, 1, 1, 100 + i, 10] })

describe('publication price context', () => {
  it('serves closes around a public finding and the change since publication', async () => {
    const f = await finding('adrian', 'NVDA')
    const calls = []
    const engine = { getDailyBars: async (t, s, e) => { calls.push([t, s, e]); return { bars: bars.filter(b => b[0] >= s && b[0] <= e), sha256: 'abcdef0123456789ff' } } }
    const p = await publicationPrices(f.id, { prismaClient: db, engine, today: '2026-11-30' })
    expect(calls).toEqual([['NVDA', '2026-08-20', '2026-11-30']])
    expect(p).toMatchObject({ symbol: 'NVDA', published: '2026-11-20', since: { session: '2026-11-20', close: 119, last: { session: '2026-11-30', close: 129 }, sessions: 10 }, sourceRef: 'alpha-engine:bars:NVDA:abcdef0123456789' })
    expect(p.closes).toHaveLength(30)
    expect(p.since.change).toBeCloseTo(129 / 119 - 1)

    const hidden = await finding('maya', 'ORCL')
    expect(await publicationPrices(hidden.id, { prismaClient: db, engine })).toBeNull()
    const down = { getDailyBars: async () => { throw Object.assign(new Error('down'), { statusCode: 503 }) } }
    expect((await publicationPrices(f.id, { prismaClient: db, engine: down, today: '2026-12-01' })).closes).toEqual([])
  })

  it('passes each citation\'s stored chart series to the publication', async () => {
    const f = await finding('adrian', 'NVDA')
    const chart = { type: 'analogs', symbol: 'NVDA', horizon: 21, distribution: { median: 0.137 }, analogs: [] }
    const { evidence } = await recordEvidence({ ownerKind: 'platform_agent', ownerId: 'adrian', sourceKind: 'engine', sourceRef: 'alpha-engine:analogs:ticker:NVDA:21:2026-11-20', session: '2026-11-20',
      title: 'Historical analogs: NVDA', summary: 'x', evidenceClass: 'descriptive', provenance: { chart } }, { prismaClient: db })
    await linkEntries({ fromEntryId: f.id, evidenceId: evidence.id, relation: 'supports', session: '2026-11-20' }, { prismaClient: db })
    expect((await getPublication(f.id, { prismaClient: db })).citations[0].chart).toEqual(chart)
  })
})
