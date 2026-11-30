/**
 * Read-only, point-in-time AI decision memory.
 * Historical BotEvents remain immutable. Market movements are computed using
 * dated quotes and must never be confused with realized trading P&L.
 */
import { createHash } from 'node:crypto'
import { storedDecision } from './researchBundle.js'

const SESSION = /^\d{4}-\d{2}-\d{2}$/
const round = n => Math.round((n + Number.EPSILON) * 100) / 100
const DEFAULT_CYCLES = 5
const DEFAULT_MAX_BYTES = 16_384

export class DecisionMemoryError extends Error {
  constructor(message) { super(message); this.name = 'DecisionMemoryError' }
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]))
  }
  return value
}

function compactDecision(row) {
  const symbol = typeof row?.symbol === 'string' ? row.symbol.toUpperCase() : ''
  const action = typeof row?.action === 'string' ? row.action.toUpperCase() : ''
  if (!/^[A-Z][A-Z0-9.]{0,9}$/.test(symbol) || !['BUY','SELL','HOLD'].includes(action)) return null
  return {
    symbol, action,
    confidence: Number.isFinite(row.confidence) ? row.confidence : null,
    confidenceType: 'uncalibrated',
    horizonCalendarDays: Number.isInteger(row.horizonCalendarDays) && row.horizonCalendarDays >= 1 && row.horizonCalendarDays <= 90 ? row.horizonCalendarDays : 7,
    horizonBasis: row.horizonCalendarDays ? 'original_conclusion' : 'standard_7_calendar_day_evaluation_not_original_forecast',
    thesis: String(row.thesis || '').slice(0, 320),
    evidence: Array.isArray(row.evidence) ? row.evidence.map(x => String(x).slice(0, 160)).slice(0, 4) : [],
    risks: Array.isArray(row.risks) ? row.risks.map(x => String(x).slice(0, 160)).slice(0, 4) : []
  }
}

export async function loadAiDecisionMemory({
  bot, asOfSession, prismaClient, engine = null,
  maxCycles = DEFAULT_CYCLES, maxBytes = DEFAULT_MAX_BYTES
}) {
  if (!bot?.id || !prismaClient?.botEvent?.findMany ||
      !SESSION.test(asOfSession || '') || Number.isNaN(Date.parse(asOfSession + 'T00:00:00Z')) ||
      !Number.isInteger(maxCycles) || maxCycles < 1 || maxCycles > 20 ||
      !Number.isInteger(maxBytes) || maxBytes < 1024 || maxBytes > 64_000) {
    throw new DecisionMemoryError('Invalid decision-memory request or data access')
  }
  const events = await prismaClient.botEvent.findMany({
    where: { botId: bot.id, type: 'decision_made' },
    orderBy: { createdAt: 'desc' },
    take: 100
  })
  if (!Array.isArray(events)) throw new DecisionMemoryError('Decision history unavailable')

  const eligible = events.filter(event => {
    const date = storedDecision(event)?.asOfSession
    return event.botId === bot.id && (event.metadata?.status === 'completed' || (event.type === 'decision_made' && event.metadata?.researchBundle?.decision)) &&
      Number.isFinite(new Date(event.createdAt).getTime()) && new Date(event.createdAt).toISOString().slice(0, 10) <= asOfSession &&
      SESSION.test(date || '') && date < asOfSession &&
      Array.isArray(storedDecision(event)?.decisions || storedDecision(event)?.symbolEvaluations)
  }).sort((a, b) => storedDecision(b).asOfSession.localeCompare(storedDecision(a).asOfSession) ||
    String(b.id).localeCompare(String(a.id))).slice(0, maxCycles)

  const quote = createDatedQuoteReader(engine)

  const history = []
  for (const event of eligible) {
    const original = storedDecision(event)
    const selected = (original.decisions || original.symbolEvaluations).map(compactDecision).filter(Boolean).slice(0, 10)
    const decisions = []
    for (const entry of selected) {
      const oldPrice = await quote(entry.symbol, original.asOfSession)
      const currentPrice = await quote(entry.symbol, asOfSession)
      const priceChangePct = oldPrice != null && currentPrice != null
        ? round((currentPrice / oldPrice - 1) * 100) : null
      let thesisAlignment = 'unobserved'
      if (priceChangePct !== null) {
        if (entry.action === 'BUY') {
          thesisAlignment = priceChangePct > 0 ? 'favorable_price_movement' : (priceChangePct < 0 ? 'adverse_price_movement' : 'neutral')
        } else if (entry.action === 'SELL') {
          thesisAlignment = priceChangePct < 0 ? 'favorable_price_movement' : (priceChangePct > 0 ? 'adverse_price_movement' : 'neutral')
        }
      }
      const fixedHorizonOutcome = await observeFixedHorizon({ symbol: entry.symbol, decisionSession: original.asOfSession, asOfSession, horizonCalendarDays: entry.horizonCalendarDays, quote })
      decisions.push({
        ...entry, fixedHorizonOutcome, observedThroughSession: asOfSession,
        observedPriceChangePct: priceChangePct,
        thesisAlignment,
        observationType: 'subsequent_market_price_change_not_trading_pnl',
        observationStatus: oldPrice != null && currentPrice != null ? 'observed' : 'unavailable'
      })
    }
    history.push({
      researchEventId: event.id,
      analyticalReview: original.analyticalReview || null,
      decisionSession: original.asOfSession,
      marketSummary: String(original.marketSummary || '').slice(0, 500),
      decisions
    })
  }

  const fills = prismaClient.execution?.findMany
    ? await prismaClient.execution.findMany({
      where: {
        botId: bot.id, status: 'filled',
        simSession: { lte: asOfSession },
        filledQuantity: { gt: 0 }, filledPrice: { gt: 0 }
      },
      orderBy: { filledAt: 'desc' },
      take: 20
    })
    : []
  if (!Array.isArray(fills)) throw new DecisionMemoryError('Simulated fills unavailable')
  const observedPaperFills = fills
    .filter(f => f.botId === bot.id && SESSION.test(f.simSession || '') &&
      f.simSession <= asOfSession && (!f.filledAt || new Date(f.filledAt).toISOString().slice(0, 10) <= asOfSession) && ['buy','sell'].includes(f.direction) &&
      Number.isFinite(Number(f.filledPrice)) && Number.isFinite(Number(f.filledQuantity)))
    .map(f => ({
      id: f.id,
      session: f.simSession,
      symbol: f.ticker,
      action: f.direction.toUpperCase(),
      quantity: Number(f.filledQuantity),
      fillPrice: Number(f.filledPrice)
    }))
  const snapshot = {
    memoryVersion: '2.0.0',
    asOfSession,
    history,
    observedPaperFills,
    disclaimer: 'Historical decisions and observed prices are not evidence of predictive skill. Market price changes are not realized portfolio profit.'
  }
  if (maxBytes === DEFAULT_MAX_BYTES) {
    while (snapshot.history.length > 1 && Buffer.byteLength(JSON.stringify(snapshot), 'utf8') > maxBytes) {
      snapshot.history.pop(); snapshot.truncated = true
    }
  }
  const canonicalJson = JSON.stringify(canonical(snapshot))
  if (Buffer.byteLength(canonicalJson, 'utf8') > maxBytes) {
    throw new DecisionMemoryError('Decision-memory context exceeds byte budget')
  }
  return {
    ...snapshot,
    fingerprint: createHash('sha256').update(canonicalJson).digest('hex')
  }
}

/** Partner memory never reads viewer conversations or another partner's reports. */
export async function loadResearchDecisionMemory({ partnerId, asOf, db, excludeSessionId, engine = null }) {
  const cutoff = new Date(asOf)
  if (!partnerId || !Number.isFinite(cutoff.getTime())) throw new DecisionMemoryError('Invalid research memory scope')
  const sessions = db.researchSession?.findMany ? await db.researchSession.findMany({
    where: { partnerId, viewerUserId: null, status: 'completed', completedAt: { lt: cutoff }, id: { not: excludeSessionId } },
    orderBy: { completedAt: 'desc' }, take: 5
  }) : []
  const history = sessions.filter(s => s.partnerId === partnerId && s.viewerUserId == null && s.status === 'completed' &&
    s.id !== excludeSessionId && s.completedAt && new Date(s.completedAt) < cutoff)
    .map(s => ({ sessionId: s.id, question: String(s.question).slice(0, 300),
      configurationVersionId: s.configurationVersionId, mandateVersion: s.mandateVersion,
      summary: String(s.report?.summary || '').slice(0, 500),
      decisionSession: s.report?.evidenceAsOfSession,
      findings: (s.report?.findings || []).slice(0, 4), analyticalReview: s.report?.analyticalReview || null }))
  const quote = createDatedQuoteReader(engine)
  for (const prior of history) {
    prior.findings = await Promise.all(prior.findings.map(async finding => ({ ...finding,
      observedOutcome: finding.symbol && SESSION.test(prior.decisionSession || '')
        ? await observeFixedHorizon({ symbol: finding.symbol, decisionSession: prior.decisionSession,
          asOfSession: cutoff.toISOString().slice(0, 10), horizonCalendarDays: finding.horizonCalendarDays || 7, quote })
        : { status: 'not_applicable', reason: 'No dated symbol forecast was recorded; substantive thesis resolution requires new evidence.' }
    })))
  }
  const theses = db.researchThesis?.findMany ? await db.researchThesis.findMany({
    where: { partnerId, createdAt: { lt: cutoff } }, take: 8, orderBy: { createdAt: 'desc' },
    include: { assessments: { where: { recordedAt: { lt: cutoff }, session: { viewerUserId: null, status: 'completed' } }, orderBy: { recordedAt: 'desc' }, take: 3 } }
  }) : []
  return { memoryVersion: '2.0.0', history,
    theses: theses.filter(t => t.partnerId === partnerId && t.createdAt && new Date(t.createdAt) < cutoff)
      .map(t => ({ id: t.id, statement: t.statement, assessments: (t.assessments || []).filter(a => new Date(a.recordedAt) < cutoff) })),
    disclaimer: 'Prior model findings and thesis assessments are unverified. Missing observations are not successful predictions.' }
}


function createDatedQuoteReader(engine) {
  const cache = new Map()
  return async (symbol, session) => {
    const key = symbol + '|' + session
    if (!cache.has(key)) cache.set(key, (async () => {
      try {
        const response = await engine?.getSessionClose?.(symbol, session)
        const price = Number(response?.close)
        return response?.session === session && Number.isFinite(price) && price > 0 ? price : null
      } catch { return null }
    })())
    return cache.get(key)
  }
}
export async function observeFixedHorizon({ symbol, decisionSession, asOfSession, horizonCalendarDays = 7, quote }) {
  if (!SESSION.test(decisionSession || '') || !Number.isInteger(horizonCalendarDays) || horizonCalendarDays < 1 || horizonCalendarDays > 90) throw new DecisionMemoryError('Invalid outcome horizon')
  const targetSession = new Date(Date.parse(decisionSession + 'T00:00:00Z') + horizonCalendarDays * 86400000).toISOString().slice(0, 10)
  const mature = targetSession <= asOfSession
  const start = mature ? await quote(symbol, decisionSession) : null
  const end = mature ? await quote(symbol, targetSession) : null
  return { targetSession, horizonCalendarDays,
    status: !mature ? 'pending' : start != null && end != null ? 'observed' : 'unavailable',
    priceChangePct: start != null && end != null ? round((end / start - 1) * 100) : null,
    observationType: 'market_price_change_not_trading_pnl_or_hypothesis_validation' }
}
