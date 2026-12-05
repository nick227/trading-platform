import { describe, it, expect, beforeEach } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { ensureStandingObjectives, createEntry, recordEvidence, linkEntries, correctFinding, getPublication, listPublications, publicationSlug, researchNetwork } from '../../src/services/researchLedger/index.js'

let db
const o = () => ({ prismaClient: db })
beforeEach(async () => {
  db = createMemoryPrisma()
  await ensureStandingObjectives({ prismaClient: db, now: new Date('2026-12-04T20:00:00Z'), log: { log() {}, warn() {} } })
  for (const h of ['victor', 'maya', 'evelyn']) {
    await db.publicProfile.create({ data: { id: `prof_${h}`, handle: h, displayName: h, profileKind: 'platform_personality', status: 'active', visibility: h === 'maya' ? 'private' : 'public', ownerUserId: `u_${h}` } })
  }
})

async function finding(owner, title, extra = {}) {
  const [objective] = await db.researchLedgerEntry.findMany({ where: { ownerId: owner, kind: 'objective' } })
  const { entry } = await createEntry({ ownerKind: 'platform_agent', ownerId: owner, kind: 'finding', status: 'published', session: extra.session ?? '2026-12-04',
    parentId: objective.id, title, symbol: extra.symbol ?? 'SPY', body: { claim: `${title} claim.`, basis: 'Because.', limitations: ['Not a forecast.'], evidenceRefs: ['x'] } }, o())
  return entry
}

describe('research publications', () => {
  it('serves a public finding with citations, context, corrections and related research', async () => {
    const f = await finding('victor', 'Risk-off regime')
    const { evidence } = await recordEvidence({ ownerKind: 'platform_agent', ownerId: 'victor', sourceKind: 'engine', sourceRef: 'alpha-engine:regime:SPY', session: '2026-12-04',
      title: 'Alpha Engine market regime for SPY', summary: 'VIX/VIX3M 0.96', evidenceClass: 'descriptive' }, o())
    await linkEntries({ fromEntryId: f.id, evidenceId: evidence.id, relation: 'supports', session: '2026-12-04', note: 'regime' }, o())
    await correctFinding({ entryId: f.id, note: '0.96 is contango.', correctedText: 'Mild contango.', by: 'tradeloom', session: '2026-12-05' }, o())
    const older = await finding('victor', 'Bonds lead', { session: '2026-12-01', symbol: 'TLT' })
    const hidden = await finding('maya', 'Private profile finding')

    const p = await getPublication(f.id, o())
    expect(p).toMatchObject({ title: 'Risk-off regime', slug: 'risk-off-regime', author: { handle: 'victor', name: 'Victor' }, claim: 'Risk-off regime claim.' })
    expect(p.citations).toEqual([expect.objectContaining({ relation: 'supports', title: 'Alpha Engine market regime for SPY', summary: 'VIX/VIX3M 0.96', evidenceClass: 'descriptive' })])
    expect(p.corrections).toEqual([{ session: '2026-12-05', note: '0.96 is contango.', correctedText: 'Mild contango.', by: 'TradeLoom' }])
    expect(p.context).toMatchObject({ kind: 'objective' })
    expect(p.revisions.map(r => r.revision)).toEqual([1, 2])
    expect(p.related.sameAuthor.map(c => c.id)).toEqual([older.id])
    expect(await getPublication(hidden.id, o())).toBeNull()
    expect(await getPublication(older.id + 'x', o())).toBeNull()

    expect((await listPublications({}, o())).map(c => c.title)).toEqual(['Risk-off regime', 'Bonds lead'])
    expect((await listPublications({ symbol: 'tlt' }, o())).map(c => c.title)).toEqual(['Bonds lead'])
    expect((await listPublications({ handle: 'maya' }, o()))).toEqual([])
    expect(publicationSlug('NVDA: 80% range — $123')).toBe('nvda-80-range-123')
  })

  it('maps the network: cross-analyst challenges and evidence two public analysts share, never private profiles', async () => {
    const f = await finding('victor', 'Risk-off regime')
    const e = await finding('evelyn', 'Trend broken')
    const m = await finding('maya', 'Private view')
    for (const [owner, entry] of [['victor', f], ['evelyn', e], ['maya', m]]) {
      const { evidence } = await recordEvidence({ ownerKind: 'platform_agent', ownerId: owner, sourceKind: 'engine', sourceRef: 'alpha-engine:regime:SPY', session: '2026-12-04',
        title: 'Alpha Engine market regime for SPY', evidenceClass: 'descriptive' }, o())
      await linkEntries({ fromEntryId: entry.id, evidenceId: evidence.id, relation: 'supports', session: '2026-12-04' }, o())
    }
    const [thesis] = await db.researchLedgerEntry.findMany({ where: { ownerId: 'victor', kind: 'objective' } })
    const { entry: q } = await createEntry({ ownerKind: 'platform_agent', ownerId: 'evelyn', kind: 'question', status: 'open', session: '2026-12-05', title: 'Challenge', body: { question: 'Is risk-off descriptive only?' } }, o())
    await linkEntries({ fromEntryId: q.id, toEntryId: thesis.id, relation: 'challenges', session: '2026-12-05' }, o())

    const n = await researchNetwork(o())
    expect(n.nodes.map(x => x.handle)).toEqual(['evelyn', 'victor'])
    expect(n.nodes.find(x => x.handle === 'victor').counts.findings).toBe(1)
    expect(n.interactions).toEqual([expect.objectContaining({ kind: 'challenge', from: 'evelyn', to: 'victor', text: 'Is risk-off descriptive only?' })])
    expect(n.shared).toEqual([{ sourceRef: 'alpha-engine:regime:SPY', title: 'Alpha Engine market regime for SPY', owners: ['evelyn', 'victor'] }])
  })
})
