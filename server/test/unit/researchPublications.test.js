import { describe, it, expect, beforeEach } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { ensureStandingObjectives, createEntry, recordEvidence, linkEntries, correctFinding, getPublication, listPublications, publicationSlug, researchNetwork, researchCalendar, researchAccuracy, symbolResearch } from '../../src/services/researchLedger/index.js'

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

  it('dates the research: watched events, theses due for review, questions due, outlook revisits; never private profiles', async () => {
    const at = (owner, kind, extra) => createEntry({ ownerKind: 'platform_agent', ownerId: owner, session: '2026-12-04', ...extra, kind }, o())
    await at('victor', 'watch_item', { status: 'scheduled', title: 'December CPI release', eventDate: '2026-12-12', eventDateBasis: 'estimated', body: { eventType: 'macro', expectation: 'No regime change.' } })
    await at('victor', 'thesis', { status: 'investigating', title: 'Risk-off regime', dueSession: '2027-01-10', body: { statement: 'Risk-off persists.', conviction: 0.8 } })
    await at('evelyn', 'question', { status: 'open', title: 'Is the trend broken?', dueSession: '2026-12-20', body: { question: 'Is the trend broken?' } })
    await at('evelyn', 'outlook', { status: 'published', title: 'Month ahead outlook', body: { horizon: 'monthly', coversThrough: '2027-01-04', stance: 'Defensive.' } })
    await at('maya', 'watch_item', { status: 'scheduled', title: 'Private event', eventDate: '2026-12-10', eventDateBasis: 'confirmed', body: { eventType: 'earnings' } })
    await at('victor', 'thesis', { status: 'investigating', title: 'Too far out', dueSession: '2027-09-01', body: { statement: 'Later.' } })

    const c = await researchCalendar({ now: new Date('2026-12-05T20:00:00Z') }, o())
    expect(c).toMatchObject({ today: '2026-12-05', from: '2026-11-21', to: '2027-03-05' })
    expect(c.items.map(i => [i.date, i.type, i.author.handle, i.title])).toEqual([
      ['2026-12-12', 'economic', 'victor', 'December CPI release'],
      ['2026-12-20', 'investigation', 'evelyn', 'Is the trend broken?'],
      ['2027-01-04', 'outlook_revisit', 'evelyn', 'Month ahead outlook'],
      ['2027-01-10', 'thesis_review', 'victor', 'Risk-off regime']
    ])
    expect(c.items[0]).toMatchObject({ dateBasis: 'estimated', text: 'No regime change.' })
  })

  it('counts only Alpha Engine grades as grades; self-reviews and unchecked expectations stay separate', async () => {
    const w = (title, body, status = 'scheduled') => createEntry({ ownerKind: 'platform_agent', ownerId: 'victor', kind: 'watch_item', status, session: '2026-12-04',
      title, eventDate: '2026-12-11', eventDateBasis: 'confirmed', body: { eventType: 'scheduled_review', ...body } }, o())
    await w('SPY week', { expectation: 'SPY closes inside 600–640.', check: { symbol: 'SPY', metric: 'close_within_range', anchorSession: '2026-12-04', horizonSessions: 5, lower: 600, upper: 640 } })
    await w('QQQ week', { expectation: 'QQQ closes inside 500–540.', check: { symbol: 'QQQ', metric: 'close_within_range', anchorSession: '2026-12-04', horizonSessions: 5, lower: 500, upper: 540 }, grade: { result: 'pass', observedClose: 520, observedSession: '2026-12-11', source: 'alpha-engine', sourceRef: 'ae:grade:1' } })
    await w('CPI', { expectation: 'CPI does not change the regime.' })
    const f = await finding('victor', 'Risk-off regime')
    await correctFinding({ entryId: f.id, note: 'Contango.', correctedText: 'Mild contango.', by: 'tradeloom', session: '2026-12-05' }, o())

    const r = await researchAccuracy(o())
    expect(r.gradingAvailable).toBe(false)
    expect(r.totals).toEqual({ checked: 2, passed: 1, missed: 0, awaiting: 1 })
    expect(r.analysts.find(a => a.handle === 'victor')).toMatchObject({ checked: 2, passed: 1, awaiting: 1, unchecked: 1, corrections: 1, findings: 1 })
    expect(r.analysts.map(a => a.handle)).not.toContain('maya')
    expect(r.expectations.map(x => x.symbol).sort()).toEqual(['QQQ', 'SPY'])
  })

  it('gathers each public analyst’s perspective on one symbol, with the macro backdrop', async () => {
    await createEntry({ ownerKind: 'platform_agent', ownerId: 'evelyn', kind: 'thesis', status: 'investigating', session: '2026-12-04', title: 'SPY trend broken', symbol: 'SPY',
      dueSession: '2027-03-04', body: { statement: 'SPY is below its averages.', conviction: 0.7, convictionBasis: 'uncalibrated', invalidationConditions: ['SPY reclaims its 200-day average'] } }, o())
    await createEntry({ ownerKind: 'platform_agent', ownerId: 'evelyn', kind: 'watch_item', status: 'scheduled', session: '2026-12-04', title: 'SPY week', symbol: 'SPY',
      eventDate: '2026-12-11', eventDateBasis: 'confirmed', body: { eventType: 'scheduled_review', expectation: 'Inside 600–640.', check: { symbol: 'SPY', metric: 'close_within_range', anchorSession: '2026-12-04', horizonSessions: 5, lower: 600, upper: 640 } } }, o())
    await finding('victor', 'Risk-off regime')
    await createEntry({ ownerKind: 'platform_agent', ownerId: 'victor', kind: 'outlook', status: 'published', session: '2026-12-04', title: 'Outlook', body: { stance: 'Risk-off.', posture: 'Defensive' } }, o())
    await finding('maya', 'Private SPY view')

    const r = await symbolResearch('spy', o())
    expect(r.symbol).toBe('SPY')
    expect(r.perspectives.map(p => p.author.handle)).toEqual(['evelyn', 'victor'])
    expect(r.perspectives[0]).toMatchObject({ thesis: { title: 'SPY trend broken', conviction: 0.7, reviewBy: '2027-03-04', wrongIf: ['SPY reclaims its 200-day average'] }, publications: 0 })
    expect(r.perspectives[0].events[0]).toMatchObject({ title: 'SPY week', check: { lower: 600, upper: 640 } })
    expect(r.perspectives[1]).toMatchObject({ thesis: null, publications: 1, publication: { title: 'Risk-off regime' } })
    expect(r.backdrop).toMatchObject({ author: { handle: 'victor' }, stance: 'Risk-off.' })
    expect(await symbolResearch('not a symbol', o())).toBeNull()
  })
})
