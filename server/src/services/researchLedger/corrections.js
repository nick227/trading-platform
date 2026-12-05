/**
 * Visible corrections to published findings. The original finding (claim, basis, evidence) is
 * preserved; a correction is appended with what was wrong, what is right and who corrected it,
 * and mirrored onto the finding's public publication so every surface shows it.
 */
import prisma from '../../loaders/prisma.js'
import { reviseEntry } from './ledger.js'
import { LedgerValidationError } from './lifecycle.js'

export async function correctFinding({ entryId, note, correctedText = null, by, byHandle = null, session, actor = 'system' },
  { prismaClient = prisma } = {}) {
  const entry = await prismaClient.researchLedgerEntry.findUnique({ where: { id: entryId } })
  if (!entry || entry.kind !== 'finding') throw new LedgerValidationError('Only a finding can be corrected', 'entryId')
  if (entry.status !== 'published') throw new LedgerValidationError('Only a published finding can be corrected', 'status')
  const latest = await prismaClient.researchLedgerRevision.findFirst({ where: { entryId, revision: entry.currentRevision } })
  const prior = Array.isArray(latest?.body?.corrections) ? latest.body.corrections : []
  const correction = { note, correctedText, by, byHandle, session }
  const { entry: revised } = await reviseEntry({
    entryId, expectedRevision: entry.currentRevision, session, actor,
    body: { corrections: [...prior, correction] }, reason: `correction (${by}${byHandle ? `: ${byHandle}` : ''})`
  }, { prismaClient })

  const pubs = await prismaClient.publicResearchPublication.findMany({
    where: { sourceKind: 'research_ledger_finding', sourceRefId: entryId }
  })
  for (const pub of pubs) {
    const payload = pub.publicPayload && typeof pub.publicPayload === 'object' ? pub.publicPayload : {}
    const stored = (await prismaClient.researchLedgerRevision.findFirst({ where: { entryId, revision: revised.currentRevision } }))?.body?.corrections ?? []
    await prismaClient.publicResearchPublication.update({ where: { id: pub.id }, data: { publicPayload: { ...payload, corrections: stored } } })
  }
  return { entry: revised, publications: pubs.length }
}
