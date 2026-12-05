/**
 * Brings commissioned experiments up to date before an agent's session: reads each open request
 * from Alpha Engine's laboratory through the gateway, records status changes as the system actor,
 * and on publication records the signed result as engine evidence on the question it serves.
 * The agent then reads the verdict and must interpret it; it never edits the result.
 */
import prisma from '../../loaders/prisma.js'
import { readCommissionedExperiment } from '../ai/evidence/alphaEngineEvidenceGateway.js'
import { linkEntries, recordEvidence, reviseEntry } from '../researchLedger/ledger.js'

const VERDICT_CLASS = Object.freeze({ supported: 'supported', not_supported: 'rejected', inconclusive: 'experimental', error: null })

function compactResult(result) {
  if (!result) return null
  const keep = (o, n = 12) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, n))
  return {
    verdict: result.verdict ?? null, publishedAt: result.published_at ?? null, resultId: result.result_id ?? null,
    folds: result.folds ?? null, sample: keep(result.sample), metrics: keep(result.metrics), baseline: keep(result.baseline),
    vsBaseline: keep(result.vs_baseline), familyTrials: result.family_trials_at_run ?? null,
    limitations: Array.isArray(result.limitations) ? result.limitations.slice(0, 6).map(x => String(x).slice(0, 300)) : [],
    errorReason: result.error_reason ?? null, holdoutUsed: result.holdout_used === true
  }
}

const fmt = v => (typeof v === 'number' ? (Math.abs(v) < 10 ? v.toFixed(3) : v.toFixed(1)) : String(v))
export function resultSummary(spec, result) {
  const metrics = Object.entries(result?.metrics ?? {}).slice(0, 4).map(([k, v]) => `${k} ${fmt(v)}`).join(', ')
  const vs = Object.entries(result?.vsBaseline ?? {}).slice(0, 3).map(([k, v]) => `${k} ${fmt(v)}`).join(', ')
  return [`Verdict: ${result?.verdict ?? 'unknown'} (screen stage, ${result?.folds ?? '?'} folds, holdout not used).`,
    metrics && `Metrics: ${metrics}.`, vs && `Versus ${spec?.baseline ?? 'baseline'}: ${vs}.`,
    result?.limitations?.length ? `Limits: ${result.limitations.join(' ')}` : null].filter(Boolean).join(' ')
}

export async function syncCommissionedExperiments({ handle, engine, session, prismaClient = prisma }) {
  const open = await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind: 'platform_agent', ownerId: handle, kind: 'experiment', status: { in: ['queued', 'running'] } }, take: 20
  })
  const changes = []
  for (const e of open) {
    const rev = await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: e.id, revision: e.currentRevision } })
    const body = rev?.body ?? {}
    const read = await readCommissionedExperiment(engine, body.requestId)
    if (read.status !== 'available') continue
    const lab = read.request ?? {}
    const status = ['queued', 'running', 'published', 'failed', 'cancelled'].includes(lab.status) ? lab.status : null
    if (!status || status === e.status) continue
    const result = compactResult(lab.result)
    const verdict = result?.verdict ?? (status === 'failed' ? 'error' : null)
    try {
      await reviseEntry({ entryId: e.id, expectedRevision: e.currentRevision, session, status, actor: 'system',
        body: { verdict, result }, reason: `alpha-engine-lab:${status}` }, { prismaClient })
      if (status === 'published' && e.parentId) {
        const { evidence } = await recordEvidence({ ownerKind: 'platform_agent', ownerId: handle, sourceKind: 'engine',
          sourceRef: `alpha-engine:lab-result:${result?.resultId ?? body.requestId}`, session,
          title: `Commissioned experiment: ${body.hypothesis}`.slice(0, 300), summary: resultSummary(body.spec, result),
          evidenceClass: VERDICT_CLASS[verdict] ?? null,
          provenance: { contract: 'alpha-engine-lab-result/v1', requestId: body.requestId, preregistrationHash: body.preregistrationHash ?? null, verdict, holdoutUsed: false } },
        { prismaClient })
        for (const fromEntryId of [e.id, e.parentId]) {
          await linkEntries({ fromEntryId, evidenceId: evidence.id, relation: 'informs', session, note: `Lab verdict: ${verdict}` }, { prismaClient }).catch(() => null)
        }
      }
      changes.push({ type: 'experiment_updated', entryId: e.id, title: e.title, status, verdict })
    } catch { /* a conflicting concurrent revision is retried next session */ }
  }
  return changes
}
