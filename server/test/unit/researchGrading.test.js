import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { ensureStandingObjectives, createEntry, reviseEntry, normalizeBody } from '../../src/services/researchLedger/index.js'
import { syncExpectationGrades, gradeOutcome } from '../../src/services/researchWorkflows/gradeSync.js'
import { gradeExpectationChecks } from '../../src/services/ai/evidence/alphaEngineEvidenceGateway.js'

let db
const o = () => ({ prismaClient: db })
const CHECK = { symbol: 'ORCL', metric: 'close_within_range', anchorSession: '2026-12-09', horizonSessions: 5, lower: 87.03, upper: 109.22 }
beforeEach(async () => {
  db = createMemoryPrisma()
  await ensureStandingObjectives({ prismaClient: db, now: new Date('2026-12-04T20:00:00Z'), log: { log() {}, warn() {} } })
})

async function watch(extra = {}) {
  const [objective] = await db.researchLedgerEntry.findMany({ where: { ownerId: 'maya', kind: 'objective' } })
  const { entry } = await createEntry({ ownerKind: 'platform_agent', ownerId: 'maya', kind: 'watch_item', status: 'scheduled', session: '2026-12-04', parentId: objective.id,
    title: extra.title ?? 'ORCL Q2 earnings', symbol: 'ORCL', eventDate: extra.eventDate ?? '2026-12-09', eventDateBasis: 'estimated',
    body: { eventType: 'earnings', expectation: 'The 5-session move stays inside the 80% range.', check: extra.check ?? CHECK } }, o())
  return entry
}

const aeGrade = (id, over = {}) => ({
  id, status: 'graded', result: 'fail', observedSession: '2026-12-16', observedClose: 112.5, anchorClose: 98.2, reason: null,
  source_ref: `alpha-engine:check-grade:${id}`,
  intervalEvaluation: { covered: false, missDirection: 'above', missDistancePct: 0.03, relativePositionInRange: 1.15, intervalScore: 0.5 },
  baselineComparison: { baselineAvailable: true, baselineMethod: 'price_range/v2', lower80: 90, upper80: 106, covered: false, intervalScoreDiff: -0.02 },
  ...over
})

describe('independent grading', () => {
  it('records Alpha Engine grades as the system, cites them, and closes the expectation', async () => {
    const due = await watch()
    const later = await watch({ title: 'ORCL later', eventDate: '2026-12-20', check: { ...CHECK, anchorSession: '2026-12-20' } })
    const long = await watch({ title: 'ORCL half-year', check: { ...CHECK, horizonSessions: 126 } })
    const engine = { gradeResearchChecks: vi.fn(async checks => ({ contract: 'alpha-engine-check-grades/v1', governance: { holdoutUsed: false }, grades: checks.map(c => aeGrade(c.id)) })) }

    const out = await syncExpectationGrades({ engine, session: '2026-12-17', prismaClient: db })
    const sent = engine.gradeResearchChecks.mock.calls[0][0]
    expect(sent).toEqual([
      { ...CHECK, id: due.id, anchorBasis: 'estimated' },
      { ...CHECK, horizonSessions: 126, id: long.id, anchorBasis: 'estimated' },
    ])
    expect(out.graded).toEqual([
      { entryId: due.id, owner: 'maya', title: 'ORCL Q2 earnings', result: 'fail' },
      { entryId: long.id, owner: 'maya', title: 'ORCL half-year', result: 'fail' },
    ])

    const e = await db.researchLedgerEntry.findUnique({ where: { id: due.id } })
    expect(e.status).toBe('reviewed')
    const rev = await db.researchLedgerRevision.findFirst({ where: { entryId: due.id, revision: e.currentRevision } })
    expect(rev.actor).toBe('system')
    expect(rev.body.grade).toMatchObject({ result: 'fail', observedClose: 112.5, source: 'alpha-engine', anchorClose: 98.2,
      evaluation: { covered: false, missDirection: 'above' }, baseline: { available: true, lower: 90, upper: 106, intervalScoreDiff: -0.02 } })
    expect(rev.body.outcome).toBe('ORCL closed at $112.50 on 2026-12-16, above the expected $87.03–$109.22. Missed, graded by Alpha Engine.')
    const ev = await db.researchLedgerEvidence.findMany({ where: { ownerId: 'maya', evidenceClass: 'measured' } })
    expect(ev).toHaveLength(2)
    expect((await db.researchLedgerEntry.findUnique({ where: { id: later.id } })).status).toBe('scheduled')
    expect((await db.researchLedgerEntry.findUnique({ where: { id: long.id } })).status).toBe('reviewed')

    // Graded checks are never re-sent, and an agent can never write a grade.
    await syncExpectationGrades({ engine, session: '2026-12-18', prismaClient: db })
    expect(engine.gradeResearchChecks).toHaveBeenCalledTimes(1)
    await expect(reviseEntry({ entryId: later.id, expectedRevision: 1, session: '2026-12-18', body: { grade: { result: 'pass', source: 'alpha-engine', sourceRef: 'x' } } }, o()))
      .rejects.toThrow(/independent grader/)
  })

  it('leaves pending checks open and reports an unavailable grader without changing anything', async () => {
    const due = await watch()
    const pending = { gradeResearchChecks: async checks => ({ contract: 'alpha-engine-check-grades/v1', grades: checks.map(c => ({ id: c.id, status: 'pending', result: null, reason: 'observed_session_bar_pending' })) }) }
    expect((await syncExpectationGrades({ engine: pending, session: '2026-12-10', prismaClient: db })).graded).toEqual([])
    const down = { gradeResearchChecks: async () => { throw Object.assign(new Error('Alpha Engine 503: down'), { statusCode: 503 }) } }
    expect(await syncExpectationGrades({ engine: down, session: '2026-12-10', prismaClient: db })).toMatchObject({ status: 'unavailable', graded: [] })
    expect((await db.researchLedgerEntry.findUnique({ where: { id: due.id } })).status).toBe('scheduled')
    expect(await gradeExpectationChecks({ gradeResearchChecks: async () => ({ contract: 'other/v9', grades: [] }) }, [{ ...CHECK, id: 'a' }])).toMatchObject({ status: 'unavailable' })
    expect(await gradeExpectationChecks({ gradeResearchChecks: async () => ({ contract: 'alpha-engine-check-grades/v1', governance: { holdoutUsed: true }, grades: [] }) }, [{ ...CHECK, id: 'a' }])).toMatchObject({ status: 'rejected' })
  })

  it('accepts the expanded metrics Alpha Engine grades, and keeps a stored check byte-identical', () => {
    const body = c => normalizeBody('watch_item', { eventType: 'other', expectation: 'x', check: c }, 'scheduled').check
    expect(JSON.stringify(body(CHECK))).toBe(JSON.stringify(CHECK))
    expect(body({ symbol: 'NVDA', metric: 'relative_return_within_range', anchorSession: '2026-12-09', horizonSessions: 21, lower: -0.05, upper: 0.08, benchmarkSymbol: 'qqq' }))
      .toMatchObject({ lower: -0.05, benchmarkSymbol: 'QQQ' })
    expect(body({ symbol: '^VIX', metric: 'vix_term_structure_state', anchorSession: '2026-12-09', horizonSessions: 5, expectedState: 'contango', predictedProbability: 0.7 }))
      .toEqual({ symbol: '^VIX', metric: 'vix_term_structure_state', anchorSession: '2026-12-09', horizonSessions: 5, expectedState: 'contango', predictedProbability: 0.7 })
    expect(body({ symbol: 'ORCL', metric: 'fundamental_metric_within_range', anchorSession: '2026-12-09', horizonSessions: 63, lower: 0.25, upper: 0.32, fundamentalMetric: 'operating_margin' }))
      .toMatchObject({ fundamentalMetric: 'operating_margin' })
    expect(() => body({ ...CHECK, metric: 'vix_within_range', lower: -1 })).toThrow(/0 < lower/)
    expect(() => body({ ...CHECK, metric: 'fundamental_metric_within_range' })).toThrow(/fundamentalMetric/)
    expect(gradeOutcome({ symbol: '^VIX', metric: 'vix_term_structure_state', expectedState: 'contango' }, { result: 'pass', observedState: 'contango', observedSession: '2026-12-16' }))
      .toBe('The VIX curve was contango on 2026-12-16; the expectation was contango. Passed, graded by Alpha Engine.')
  })
})
