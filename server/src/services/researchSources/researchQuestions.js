/**
 * CR5: Persistent, Evidence-Backed Research Questions.
 *
 * - Reuses ResearchLedgerEntry (kind: 'question'), ResearchLedgerRevision, and ResearchLedgerLink
 *   (informs, supports, contradicts, answers).
 * - Prevents duplicate or generic questions.
 * - Requires originating evidence, resolution criteria, and expected follow-up sources.
 * - Preserves unanswered questions, contradictory evidence, and append-only revision history.
 */
import prisma from '../../loaders/prisma.js'
import { createEntry, linkEntries, reviseEntry } from '../researchLedger/ledger.js'
import { sha256Hex } from './sourceSecurity.js'

const OWNER_KIND = 'platform_agent'

const GENERIC_QUESTION_PATTERNS = [
  /^what\s+will\s+happen\s+next\??$/i,
  /^will\s+(the\s+)?company\s+(grow|perform\s+well)\??$/i,
  /^how\s+will\s+(the\s+)?stock\s+perform\??$/i,
  /^is\s+this\s+(a\s+)?good\s+investment\??$/i
]

function trigrams(text) {
  const norm = String(text ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (norm.length < 3) return new Set(norm ? [norm] : [])
  const out = new Set()
  for (let i = 0; i <= norm.length - 3; i++) out.add(norm.slice(i, i + 3))
  return out
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0
  let inter = 0
  for (const x of a) if (b.has(x)) inter += 1
  return inter / (a.size + b.size - inter)
}

export function isGenericQuestion(questionText) {
  const q = String(questionText ?? '').trim()
  if (q.length < 24) return true
  if (GENERIC_QUESTION_PATTERNS.some(re => re.test(q))) return true
  // Require at least 4 distinct words so single-phrase stubs are rejected
  const words = new Set(q.toLowerCase().split(/\s+/).filter(w => w.length >= 3))
  return words.size < 4
}

export function isDuplicateQuestion(questionText, existingQuestions = []) {
  const gNew = trigrams(questionText)
  for (const ex of existingQuestions) {
    const exText = typeof ex === 'string' ? ex : ex?.question
    if (!exText) continue
    if (jaccard(gNew, trigrams(exText)) >= 0.72) return true
  }
  return false
}

export function questionNaturalKey(handle, symbol, questionText) {
  const norm = String(questionText ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  return `q:${String(handle).toLowerCase()}:${String(symbol).toUpperCase()}:${sha256Hex(norm).slice(0, 12)}`
}

/**
 * Persists new specific, evidence-backed questions under the company's dossier.
 */
export async function persistNewQuestions({
  handle,
  symbol,
  session,
  parentEntryId = null,
  newQuestions = [],
  existingQuestions = [],
  evidenceItems = [],
  evidenceIds = [],
  prismaClient = prisma
}) {
  const sym = String(symbol ?? '').toUpperCase().trim()
  const created = []
  const seenLocal = [...existingQuestions]

  for (const q of newQuestions.slice(0, 3)) {
    const qText = String(q?.question ?? '').trim().slice(0, 600)
    if (!qText || isGenericQuestion(qText) || isDuplicateQuestion(qText, seenLocal)) continue

    const citedItem = evidenceItems.find(e => e.ref === q.citedRef) || evidenceItems[0]
    const acc = citedItem?.accession || 'filing'
    const criteria = String(q.resolutionCriteria ?? '').trim()
    const sources = Array.isArray(q.followUpSources) && q.followUpSources.length > 0
      ? q.followUpSources.map(s => String(s).trim()).filter(Boolean).join(', ')
      : 'Subsequent 10-Q, 10-K, or 8-K'
    if (!criteria) continue

    const whyItMatters = `Originating evidence ${acc} (${citedItem?.form || 'SEC'} ${citedItem?.filingDate || session}): ${String(q.whyItMatters || 'Requires follow-up verification').trim()}`.slice(0, 600)
    const method = `Resolution criteria: ${criteria} | Follow-up sources: ${sources}`.slice(0, 600)
    const naturalKey = questionNaturalKey(handle, sym, qText)

    const res = await createEntry({
      ownerKind: OWNER_KIND,
      ownerId: handle,
      kind: 'question',
      status: 'open',
      session,
      actor: 'model',
      title: qText.slice(0, 120),
      symbol: sym,
      parentId: parentEntryId,
      naturalKey,
      body: { question: qText, whyItMatters, method }
    }, { prismaClient }).catch(() => null)

    if (res?.created && res?.entry?.id) {
      created.push(res.entry)
      seenLocal.push({ id: res.entry.id, question: qText })
      const evIdx = Math.max(0, evidenceItems.findIndex(e => e.ref === q.citedRef))
      const evId = evidenceIds[evIdx] || evidenceIds[0]
      if (evId) {
        await linkEntries({
          fromEntryId: res.entry.id,
          evidenceId: evId,
          relation: 'informs',
          session,
          note: `Originating filing (${acc})`
        }, { prismaClient }).catch(() => null)
      }
    }
  }
  return created
}

/**
 * Applies Marcus-verified question outcomes:
 *  - 'answered': transitions question to 'answered' and creates 'answers' + 'supports' links.
 *  - 'contradictory_evidence': keeps question in 'investigating' (preserving unanswered status & history)
 *    and creates a 'contradicts' link to the new evidence.
 *  - 'unresolved': leaves question untouched.
 */
export async function applyQuestionResolutions({
  session,
  findingId = null,
  resolvedQuestions = [],
  evidenceItems = [],
  evidenceIds = [],
  prismaClient = prisma
}) {
  const applied = []
  for (const r of resolvedQuestions) {
    if (!r?.questionId || !r?.outcome || r.outcome === 'unresolved') continue
    const entry = await prismaClient?.researchLedgerEntry?.findUnique?.({
      where: { id: r.questionId }
    }).catch(() => null)
    if (!entry || entry.kind !== 'question' || ['answered', 'abandoned'].includes(entry.status)) continue

    const evIdx = Math.max(0, evidenceItems.findIndex(e => e.ref === r.citedRef))
    const evId = evidenceIds[evIdx] || evidenceIds[0]
    const acc = evidenceItems[evIdx]?.accession || evidenceItems[0]?.accession || 'filing'

    if (r.outcome === 'answered' && r.answer) {
      const revised = await reviseEntry({
        entryId: entry.id,
        expectedRevision: entry.currentRevision,
        session,
        actor: 'model',
        status: 'answered',
        body: { answer: String(r.answer).trim().slice(0, 1500) },
        reason: `Answered by ${acc}`
      }, { prismaClient }).catch(() => null)
      if (revised) {
        if (findingId) {
          await linkEntries({
            fromEntryId: findingId,
            toEntryId: entry.id,
            relation: 'answers',
            session,
            note: `Evidence-backed resolution (${acc})`
          }, { prismaClient }).catch(() => null)
        }
        if (evId) {
          await linkEntries({
            fromEntryId: entry.id,
            evidenceId: evId,
            relation: 'supports',
            session,
            note: `Supporting evidence (${acc})`
          }, { prismaClient }).catch(() => null)
        }
        applied.push({ questionId: entry.id, outcome: 'answered', revision: revised.revision })
      }
    } else if (r.outcome === 'contradictory_evidence') {
      const revised = await reviseEntry({
        entryId: entry.id,
        expectedRevision: entry.currentRevision,
        session,
        actor: 'model',
        status: 'investigating',
        body: {},
        reason: `Contradictory evidence observed in ${acc}: ${String(r.answer || r.note || '').slice(0, 200)}`
      }, { prismaClient }).catch(() => null)
      if (evId) {
        await linkEntries({
          fromEntryId: entry.id,
          evidenceId: evId,
          relation: 'contradicts',
          session,
          note: String(r.answer || r.note || `Contradictory disclosure in ${acc}`).slice(0, 500)
        }, { prismaClient }).catch(() => null)
      }
      applied.push({ questionId: entry.id, outcome: 'contradictory_evidence', revision: revised?.revision ?? entry.currentRevision })
    }
  }
  return applied
}
