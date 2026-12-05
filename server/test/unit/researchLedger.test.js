import { describe, it, expect, beforeEach } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import {
  createEntry, reviseEntry, recordEvidence, linkEntries, ensureStandingObjectives,
  getResearchOutlook, getPersonalityResearchOutlook, getResearchCounts,
  PERSONALITY_METHODOLOGIES, MENTALITIES, RESEARCH_INPUTS, methodologyView,
  LedgerValidationError, LedgerConflictError, easternSession
} from '../../src/services/researchLedger/index.js'
import { AI_PERSONALITY_ROSTER } from '../../src/services/community/personalityRoster.js'

const owner = { ownerKind: 'platform_agent', ownerId: 'victor' }
let db
const opts = () => ({ prismaClient: db })

async function thesis(extra = {}) {
  return (await createEntry({
    ...owner, kind: 'thesis', session: '2026-12-07', title: 'Late-cycle regime',
    body: { statement: 'Growth is slowing while inflation stays sticky.', conviction: 0.55 }, ...extra
  }, opts())).entry
}

beforeEach(() => { db = createMemoryPrisma() })

describe('methodologies', () => {
  it('gives all eight personalities a distinct, complete methodology', () => {
    const handles = AI_PERSONALITY_ROSTER.map(p => p.handle).sort()
    expect(Object.keys(PERSONALITY_METHODOLOGIES).sort()).toEqual(handles)
    const names = new Set()
    for (const m of Object.values(PERSONALITY_METHODOLOGIES)) {
      names.add(m.name)
      expect(MENTALITIES[m.mentality]).toBeTruthy()
      expect(m.method.length).toBeGreaterThanOrEqual(3)
      expect(m.wakeConditions.length).toBeGreaterThanOrEqual(2)
      expect(m.objectives).toHaveLength(2)
      expect(m.inputs.every(i => RESEARCH_INPUTS[i.id] && ['available', 'planned'].includes(i.status))).toBe(true)
      expect(m.horizonDays[0]).toBeLessThan(m.horizonDays[1])
    }
    expect(names.size).toBe(8)
    // Every mentality is used, so the fleet is not eight day traders.
    expect(new Set(Object.values(PERSONALITY_METHODOLOGIES).map(m => m.mentality)).size).toBe(Object.keys(MENTALITIES).length)
  })

  it('labels inputs that are not wired yet as planned', () => {
    expect(methodologyView('victor').inputs.find(i => i.id === 'macro_calendar').status).toBe('planned')
    expect(methodologyView('eleanor').inputs.find(i => i.id === 'filings').status).toBe('available')
    expect(methodologyView('nobody')).toBeNull()
  })
})

describe('research ledger lifecycle', () => {
  it('creates an entry with its first revision and appends later revisions', async () => {
    const t = await thesis()
    expect(t.status).toBe('forming')
    const { entry, revision } = await reviseEntry({
      entryId: t.id, expectedRevision: 1, session: '2026-12-08', status: 'investigating',
      body: { conviction: 0.6 }, reason: 'CPI came in hot'
    }, opts())
    expect(revision).toBe(2)
    expect(entry.status).toBe('investigating')
    const revs = await db.researchLedgerRevision.findMany({ where: { entryId: t.id } })
    expect(revs.map(r => r.revision).sort()).toEqual([1, 2])
    // The patch keeps the original statement.
    expect(revs.find(r => r.revision === 2).body.statement).toMatch(/Growth is slowing/)
  })

  it('refuses a stale revision instead of overwriting', async () => {
    const t = await thesis()
    await reviseEntry({ entryId: t.id, expectedRevision: 1, session: '2026-12-08', body: { conviction: 0.6 } }, opts())
    await expect(reviseEntry({ entryId: t.id, expectedRevision: 1, session: '2026-12-08', body: { conviction: 0.7 } }, opts()))
      .rejects.toBeInstanceOf(LedgerConflictError)
  })

  it('enforces transitions and requires invalidation conditions before a thesis is active', async () => {
    const t = await thesis()
    await expect(reviseEntry({ entryId: t.id, expectedRevision: 1, session: '2026-12-08', status: 'confirmed' }, opts()))
      .rejects.toBeInstanceOf(LedgerValidationError)
    await reviseEntry({ entryId: t.id, expectedRevision: 1, session: '2026-12-08', status: 'investigating' }, opts())
    await expect(reviseEntry({ entryId: t.id, expectedRevision: 2, session: '2026-12-09', status: 'active' }, opts()))
      .rejects.toThrow(/invalidationConditions/)
    const ok = await reviseEntry({
      entryId: t.id, expectedRevision: 2, session: '2026-12-09', status: 'active',
      body: { invalidationConditions: ['Two straight months of falling core inflation'] }
    }, opts())
    expect(ok.entry.status).toBe('active')
  })

  it('closes terminal entries and refuses further revisions', async () => {
    const q = (await createEntry({ ...owner, kind: 'question', session: '2026-12-07', title: 'Is the Fed done?', body: { question: 'Is the Fed done hiking?' } }, opts())).entry
    const done = await reviseEntry({ entryId: q.id, expectedRevision: 1, session: '2026-12-10', status: 'answered', body: { answer: 'Yes; the statement dropped tightening language.' } }, opts())
    expect(done.entry.closedSession).toBe('2026-12-10')
    await expect(reviseEntry({ entryId: q.id, expectedRevision: 2, session: '2026-12-11', body: { method: 'x' } }, opts()))
      .rejects.toThrow(/closed/)
  })

  it('freezes a watch item expectation once the event has occurred', async () => {
    const w = (await createEntry({
      ...owner, kind: 'watch_item', session: '2026-12-07', title: 'December CPI',
      eventDate: '2026-12-10', eventDateBasis: 'confirmed',
      body: { eventType: 'macro', expectation: 'Core CPI at or above 0.3% m/m' }
    }, opts())).entry
    await reviseEntry({ entryId: w.id, expectedRevision: 1, session: '2026-12-10', status: 'occurred' }, opts())
    await expect(reviseEntry({ entryId: w.id, expectedRevision: 2, session: '2026-12-10', status: 'reviewed', body: { expectation: 'Something else', outcome: 'x' } }, opts()))
      .rejects.toThrow(/frozen/)
    const reviewed = await reviseEntry({ entryId: w.id, expectedRevision: 2, session: '2026-12-11', status: 'reviewed', body: { outcome: 'Core CPI 0.2%', expectationMet: 'no' } }, opts())
    expect(reviewed.entry.status).toBe('reviewed')
  })

  it('keeps plans inside the paper simulation and caps their size', async () => {
    const t = await thesis()
    await expect(createEntry({ ...owner, kind: 'plan', session: '2026-12-07', title: 'Add TLT', parentId: t.id,
      body: { condition: 'TLT closes above its 50-day average', action: 'buy', sizePctOfCapital: 35, expiresSession: '2026-12-31' } }, opts()))
      .rejects.toThrow(/sizePctOfCapital/)
    const p = (await createEntry({ ...owner, kind: 'plan', session: '2026-12-07', title: 'Add TLT', parentId: t.id,
      body: { condition: 'TLT closes above its 50-day average', action: 'buy', sizePctOfCapital: 5, expiresSession: '2026-12-31', venue: 'live' } }, opts())).entry
    const rev = await db.researchLedgerRevision.findFirst({ where: { entryId: p.id } })
    expect(rev.body.venue).toBe('paper_simulation')
  })

  it('requires an eventDateBasis so estimated dates are always labeled', async () => {
    await expect(createEntry({ ...owner, kind: 'watch_item', session: '2026-12-07', title: 'COST earnings', eventDate: '2026-12-11',
      body: { eventType: 'earnings' } }, opts())).rejects.toThrow(/eventDateBasis/)
  })

  it('refuses a parent owned by someone else', async () => {
    const objective = (await createEntry({ ownerKind: 'platform_agent', ownerId: 'maya', kind: 'objective', session: '2026-12-07', title: 'Map catalysts',
      body: { question: 'Which catalysts matter?', successCriteria: ['A calendar'], reviewCadence: 'weekly' } }, opts())).entry
    await expect(thesis({ parentId: objective.id })).rejects.toThrow(/same owner/)
  })
})

describe('evidence and links', () => {
  it('stores evidence once per source and links it as support or contradiction', async () => {
    const t = await thesis()
    const a = await recordEvidence({ ...owner, sourceKind: 'news', sourceRef: 'alpaca:123', session: '2026-12-07', title: 'Payrolls miss' }, opts())
    const again = await recordEvidence({ ...owner, sourceKind: 'news', sourceRef: 'alpaca:123', session: '2026-12-08', title: 'Payrolls miss' }, opts())
    expect(again.created).toBe(false)
    expect(again.evidence.id).toBe(a.evidence.id)
    await linkEntries({ fromEntryId: t.id, evidenceId: a.evidence.id, relation: 'supports', session: '2026-12-07' }, opts())
    await expect(linkEntries({ fromEntryId: t.id, toEntryId: t.id, relation: 'supports', session: '2026-12-07' }, opts()))
      .rejects.toThrow(/needs evidence/)
  })

  it('lets one agent challenge another agent\'s thesis but keeps other relations within an owner', async () => {
    const victorThesis = await thesis()
    const marcusThesis = (await createEntry({ ownerKind: 'platform_agent', ownerId: 'marcus', kind: 'thesis', session: '2026-12-07',
      title: 'Victor is early', body: { statement: 'Labor data does not yet show a slowdown.' } }, opts())).entry
    await linkEntries({ fromEntryId: marcusThesis.id, toEntryId: victorThesis.id, relation: 'challenges', session: '2026-12-07' }, opts())
    await expect(linkEntries({ fromEntryId: marcusThesis.id, toEntryId: victorThesis.id, relation: 'refines', session: '2026-12-07' }, opts()))
      .rejects.toThrow(/within one owner/)
    const outlook = await getResearchOutlook({ ...owner, asOfSession: '2026-12-08' }, opts())
    expect(outlook.theses[0].challenges).toBe(1)
  })
})

describe('standing objectives and outlook', () => {
  it('seeds two standing objectives per personality, idempotently', async () => {
    const now = new Date('2026-12-07T23:00:00Z')
    const first = await ensureStandingObjectives({ prismaClient: db, now })
    expect(first.filter(r => r.created)).toHaveLength(16)
    const second = await ensureStandingObjectives({ prismaClient: db, now })
    expect(second.filter(r => r.created)).toHaveLength(0)
    expect(await db.researchLedgerEntry.count({ where: { kind: 'objective' } })).toBe(16)
  })

  it('projects methodology, open state, upcoming events and activity for a personality', async () => {
    await ensureStandingObjectives({ prismaClient: db, now: new Date('2026-12-07T23:00:00Z') })
    await thesis()
    await createEntry({ ...owner, kind: 'watch_item', session: '2026-12-07', title: 'December CPI', eventDate: '2026-12-10', eventDateBasis: 'confirmed', body: { eventType: 'macro' } }, opts())
    await createEntry({ ...owner, kind: 'watch_item', session: '2026-12-07', title: 'Old event', eventDate: '2026-12-01', eventDateBasis: 'estimated', body: { eventType: 'macro' } }, opts())
    const outlook = await getPersonalityResearchOutlook('victor', { prismaClient: db, now: new Date('2026-12-08T15:00:00Z') })
    expect(outlook.methodology.name).toBe('Macro regime rotation')
    expect(outlook.asOfSession).toBe('2026-12-08')
    expect(outlook.objectives).toHaveLength(2)
    expect(outlook.objectives[0].origin).toBe('mandate')
    expect(outlook.theses).toHaveLength(1)
    expect(outlook.upcoming.map(u => u.title)).toEqual(['December CPI'])
    expect(outlook.activity[0]).toMatchObject({ kind: expect.any(String), label: expect.any(String) })
    expect(outlook.counts).toMatchObject({ objectives: 2, theses: 1, watching: 2 })
    expect(await getPersonalityResearchOutlook('nobody', { prismaClient: db })).toBeNull()
  })

  it('counts open research per owner for directory cards', async () => {
    await ensureStandingObjectives({ prismaClient: db, now: new Date('2026-12-07T23:00:00Z') })
    await thesis()
    const counts = await getResearchCounts('platform_agent', ['victor', 'maya'], opts())
    expect(counts.victor).toMatchObject({ objectives: 2, theses: 1 })
    expect(counts.maya).toMatchObject({ objectives: 2, theses: 0 })
  })

  it('uses the New York calendar date as the session', () => {
    expect(easternSession(new Date('2026-12-08T03:00:00Z'))).toBe('2026-12-07')
  })
})
