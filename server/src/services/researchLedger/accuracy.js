/**
 * Research accuracy: what each public analyst has put on the record that can be checked, and how
 * it has fared. Grades come only from Alpha Engine (body.grade); an analyst's own review is
 * reported separately and never counted as a grade. Corrections, invalidated theses and
 * retractions are counted from the ledger. Public personalities only.
 */
import prisma from '../../loaders/prisma.js'
import { author, visibleHandles } from './publications.js'
import { PERSONALITY_METHODOLOGIES } from './methodologies.js'

const AGENT = 'platform_agent'

export async function researchAccuracy({ prismaClient = prisma } = {}) {
  const open = await visibleHandles(prismaClient)
  const handles = Object.keys(PERSONALITY_METHODOLOGIES).filter(h => open.has(h))
  const entries = handles.length ? await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind: AGENT, ownerId: { in: handles }, kind: { in: ['watch_item', 'finding', 'thesis'] } }
  }) : []
  const bodyOf = async e => (await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: e.id, revision: e.currentRevision } }))?.body ?? {}

  const analysts = new Map(handles.map(h => [h, { ...author(h), checked: 0, awaiting: 0, passed: 0, missed: 0, ungradeable: 0, unchecked: 0, selfReviewed: 0,
    corrections: 0, retractions: 0, invalidated: 0, findings: 0 }]))
  const expectations = []
  for (const e of entries) {
    const a = analysts.get(e.ownerId)
    if (e.kind === 'watch_item') {
      const b = await bodyOf(e)
      if (!b.expectation) continue
      if (b.check && Number(b.check.upper) > Number(b.check.lower)) {
        a.checked += 1
        const result = b.grade?.result ?? null
        if (result === 'pass') a.passed += 1
        else if (result === 'fail') a.missed += 1
        else if (result) a.ungradeable += 1
        else a.awaiting += 1
        expectations.push({ id: e.id, author: a && author(e.ownerId), title: e.title, symbol: b.check.symbol ?? e.symbol, closes: e.eventDate, status: e.status,
          expectation: b.expectation, check: b.check, grade: b.grade ?? null })
      } else {
        a.unchecked += 1
        if (e.status === 'reviewed' && b.expectationMet != null) a.selfReviewed += 1
      }
    } else if (e.kind === 'finding') {
      const b = await bodyOf(e)
      if (e.status === 'published' || e.status === 'retracted') a.findings += 1
      a.corrections += (b.corrections ?? []).length
      if (e.status === 'retracted') a.retractions += 1
    } else if (e.kind === 'thesis' && e.status === 'invalidated') a.invalidated += 1
  }
  expectations.sort((x, y) => String(y.closes ?? '').localeCompare(String(x.closes ?? '')))
  const total = [...analysts.values()].reduce((t, a) => ({ checked: t.checked + a.checked, passed: t.passed + a.passed, missed: t.missed + a.missed, awaiting: t.awaiting + a.awaiting }), { checked: 0, passed: 0, missed: 0, awaiting: 0 })
  return { gradingAvailable: false, totals: total, analysts: [...analysts.values()], expectations: expectations.slice(0, 40) }
}
