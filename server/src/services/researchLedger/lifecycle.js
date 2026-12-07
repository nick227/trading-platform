/**
 * Research ledger lifecycles. Each kind has a closed set of statuses, the
 * transitions allowed between them, and a body validator. Validation is the only
 * gate between a writer (model, system, user) and the append-only ledger.
 */

export const OWNER_KINDS = Object.freeze(['platform_agent', 'research_partner'])
export const ACTORS = Object.freeze(['model', 'system', 'user', 'mandate'])
export const SESSION = /^\d{4}-\d{2}-\d{2}$/
const TICKER = /^[A-Z][A-Z0-9.]{0,9}$/

export class LedgerValidationError extends Error {
  constructor(message, field = null) {
    super(message)
    this.name = 'LedgerValidationError'
    this.code = 'LEDGER_INVALID'
    this.statusCode = 400
    this.field = field
  }
}

const fail = (message, field) => { throw new LedgerValidationError(message, field) }
const text = (value, max, field, { required = false } = {}) => {
  if (value == null || value === '') {
    if (required) fail(`${field} is required`, field)
    return null
  }
  if (typeof value !== 'string') fail(`${field} must be text`, field)
  const out = value.trim().slice(0, max)
  if (required && !out) fail(`${field} is required`, field)
  return out || null
}
const list = (value, maxItems, maxLen, field, { required = false } = {}) => {
  if (value == null) {
    if (required) fail(`${field} is required`, field)
    return []
  }
  if (!Array.isArray(value)) fail(`${field} must be a list`, field)
  const out = value.map(v => text(v, maxLen, field)).filter(Boolean).slice(0, maxItems)
  if (required && !out.length) fail(`${field} needs at least one item`, field)
  return out
}
const oneOf = (value, allowed, field, { required = false } = {}) => {
  if (value == null) {
    if (required) fail(`${field} is required`, field)
    return null
  }
  if (!allowed.includes(value)) fail(`${field} must be one of ${allowed.join(', ')}`, field)
  return value
}
const unit = (value, field) => {
  if (value == null) return null
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0 || n > 1) fail(`${field} must be between 0 and 1`, field)
  return Math.round(n * 1000) / 1000
}
const session = (value, field, { required = false } = {}) => {
  if (value == null) {
    if (required) fail(`${field} is required`, field)
    return null
  }
  if (!SESSION.test(String(value)) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) fail(`${field} must be YYYY-MM-DD`, field)
  return String(value)
}

const CADENCE = ['weekly', 'monthly', 'quarterly']
const EVENT_TYPES = ['earnings', 'macro', 'filing', 'price_condition', 'regime', 'scheduled_review', 'other']
const PLAN_ACTIONS = ['buy', 'add', 'trim', 'sell']

/**
 * Body validators return a normalized copy; `status` is the status the revision
 * will have, so required fields can depend on lifecycle stage.
 */
const KINDS = {
  objective: {
    statuses: ['active', 'paused', 'achieved', 'abandoned'],
    initial: ['active', 'paused'],
    terminal: ['achieved', 'abandoned'],
    transitions: { active: ['paused', 'achieved', 'abandoned'], paused: ['active', 'abandoned'] },
    body: (b, status) => ({
      question: text(b.question, 600, 'question', { required: true }),
      rationale: text(b.rationale, 1200, 'rationale'),
      successCriteria: list(b.successCriteria, 6, 300, 'successCriteria', { required: true }),
      reviewCadence: oneOf(b.reviewCadence, CADENCE, 'reviewCadence', { required: true }),
      progress: text(b.progress, 1200, 'progress'),
      outcome: text(b.outcome, 1200, 'outcome', { required: ['achieved', 'abandoned'].includes(status) })
    })
  },
  thesis: {
    statuses: ['forming', 'investigating', 'active', 'under_review', 'confirmed', 'invalidated', 'expired', 'abandoned'],
    initial: ['forming', 'investigating'],
    terminal: ['confirmed', 'invalidated', 'expired', 'abandoned'],
    transitions: {
      forming: ['investigating', 'abandoned'],
      investigating: ['active', 'forming', 'abandoned', 'invalidated'],
      active: ['under_review', 'confirmed', 'invalidated', 'expired'],
      under_review: ['active', 'confirmed', 'invalidated', 'expired']
    },
    body: (b, status) => {
      const live = ['active', 'under_review'].includes(status)
      const STATEMENT_STATUSES = ['open', 'confirmed', 'revised', 'missed', 'withdrawn', 'superseded', 'indeterminate']
      const STATEMENT_CATEGORIES = ['guidance', 'capital_allocation', 'operational', 'risk_outlook', 'executive']
      const PERIOD_TYPES = ['quarter', 'ytd', 'annual', 'point_in_time']
      const METRIC_UNITS = ['USD_M', 'USD_B', 'USD_K', 'USD', 'PCT', 'PER_SHARE', 'COUNT', 'OTHER']
      const ACCOUNTING_BASES = ['gaap', 'non_gaap', 'operational', 'guidance']

      const normDossierList = (arr, maxItems) => (Array.isArray(arr) ? arr : [])
        .slice(0, maxItems)
        .map(item => {
          if (typeof item === 'string') {
            const t = item.trim().slice(0, 300)
            return t ? { text: t } : null
          }
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            const t = text(item.text ?? item.fact ?? item.statement, 300, 'dossier.text')
            if (!t) return null
            return {
              ...(item.statementId ? { statementId: text(item.statementId, 40, 'dossier.statementId') } : {}),
              text: t,
              period: text(item.period ?? item.fiscalPeriod, 40, 'dossier.period'),
              ...(item.targetPeriod !== undefined ? { targetPeriod: text(item.targetPeriod, 40, 'dossier.targetPeriod') } : {}),
              ...(item.category ? { category: oneOf(item.category, STATEMENT_CATEGORIES, 'dossier.category') } : {}),
              accession: text(item.accession, 40, 'dossier.accession'),
              citedRef: text(item.citedRef, 20, 'dossier.citedRef'),
              status: item.status ? oneOf(item.status, STATEMENT_STATUSES, 'dossier.status') : null,
              ...(item.resolutionNote ? { resolutionNote: text(item.resolutionNote, 240, 'dossier.resolutionNote') } : {}),
              ...(item.resolvedByAccession ? { resolvedByAccession: text(item.resolvedByAccession, 40, 'dossier.resolvedByAccession') } : {})
            }
          }
          return null
        })
        .filter(Boolean)

      const normMetricsList = (arr, maxItems = 20) => (Array.isArray(arr) ? arr : [])
        .slice(0, maxItems)
        .map(m => {
          if (!m || typeof m !== 'object' || Array.isArray(m)) return null
          const metricKey = text(m.metricKey ?? m.key, 64, 'dossier.metricKey')
          const fiscalPeriod = text(m.fiscalPeriod ?? m.period, 40, 'dossier.fiscalPeriod')
          const val = Number(m.value)
          if (!metricKey || !fiscalPeriod || !Number.isFinite(val)) return null
          return {
            metricKey: metricKey.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, ''),
            label: text(m.label ?? metricKey, 100, 'dossier.label'),
            fiscalPeriod,
            periodType: oneOf(m.periodType ?? 'quarter', PERIOD_TYPES, 'dossier.periodType'),
            comparablePriorPeriod: text(m.comparablePriorPeriod, 40, 'dossier.comparablePriorPeriod'),
            value: Math.round(val * 10000) / 10000,
            unit: oneOf(m.unit ?? 'OTHER', METRIC_UNITS, 'dossier.unit'),
            currency: text(m.currency, 10, 'dossier.currency'),
            accountingBasis: oneOf(m.accountingBasis ?? 'gaap', ACCOUNTING_BASES, 'dossier.accountingBasis'),
            isRestated: Boolean(m.isRestated),
            ...(m.restatedFromValue != null && Number.isFinite(Number(m.restatedFromValue))
              ? { restatedFromValue: Math.round(Number(m.restatedFromValue) * 10000) / 10000 }
              : {}),
            accession: text(m.accession, 40, 'dossier.accession'),
            citedRef: text(m.citedRef, 20, 'dossier.citedRef')
          }
        })
        .filter(Boolean)

      const RISK_STATUSES = ['new', 'escalated', 'quantified', 'unchanged', 'superseded', 'omitted_unverified']
      const normRisksList = (arr, maxItems = 15) => (Array.isArray(arr) ? arr : [])
        .slice(0, maxItems)
        .map(r => {
          if (!r || typeof r !== 'object' || Array.isArray(r)) return null
          const title = text(r.title ?? r.text, 240, 'dossier.riskTitle')
          if (!title) return null
          return {
            riskId: text(r.riskId, 40, 'dossier.riskId'),
            category: text(r.category, 60, 'dossier.riskCategory'),
            title,
            status: oneOf(r.status ?? 'new', RISK_STATUSES, 'dossier.riskStatus'),
            quantifiedExposure: text(r.quantifiedExposure, 160, 'dossier.quantifiedExposure'),
            accession: text(r.accession, 40, 'dossier.accession'),
            period: text(r.period, 40, 'dossier.period'),
            citedRef: text(r.citedRef, 20, 'dossier.citedRef')
          }
        })
        .filter(Boolean)

      const MACRO_REVISION_STATUSES = ['initial', 'revised', 'unchanged']
      const normMacroList = (arr, maxItems = 30) => (Array.isArray(arr) ? arr : [])
        .slice(0, maxItems)
        .map(m => {
          if (!m || typeof m !== 'object' || Array.isArray(m)) return null
          const seriesId = text(m.seriesId, 48, 'dossier.macroSeriesId')
          const observationDate = text(m.observationDate, 20, 'dossier.macroObservationDate')
          if (!seriesId || !observationDate) return null
          const numOrNull = v => (v == null || !Number.isFinite(Number(v)) ? null : Number(v))
          return {
            seriesId,
            releaseKey: text(m.releaseKey, 80, 'dossier.macroReleaseKey'),
            observationDate,
            releaseDate: text(m.releaseDate, 20, 'dossier.macroReleaseDate'),
            vintageDate: text(m.vintageDate, 20, 'dossier.macroVintageDate'),
            revisionStatus: oneOf(m.revisionStatus ?? 'initial', MACRO_REVISION_STATUSES, 'dossier.macroRevisionStatus'),
            value: numOrNull(m.value),
            priorValue: numOrNull(m.priorValue),
            priorVintageValue: numOrNull(m.priorVintageValue),
            deltaAbs: numOrNull(m.deltaAbs),
            deltaPct: numOrNull(m.deltaPct),
            bpsChange: numOrNull(m.bpsChange),
            unit: text(m.unit, 40, 'dossier.macroUnit'),
            sourceKind: text(m.sourceKind, 40, 'dossier.macroSourceKind'),
            citedRef: text(m.citedRef, 20, 'dossier.citedRef')
          }
        })
        .filter(Boolean)

      const normIndustryComparisons = (arr, maxItems = 15) => (Array.isArray(arr) ? arr : [])
        .slice(0, maxItems)
        .map(c => {
          if (!c || typeof c !== 'object' || Array.isArray(c)) return null
          const industryKey = text(c.industryKey, 48, 'dossier.industryKey')
          const metricKey = text(c.metricKey, 64, 'dossier.metricKey')
          if (!industryKey || !metricKey) return null
          return {
            industryKey,
            metricKey,
            label: text(c.label, 120, 'dossier.label'),
            comparabilityBasis: text(c.comparabilityBasis, 80, 'dossier.comparabilityBasis'),
            unit: text(c.unit, 24, 'dossier.unit'),
            leaderSymbol: text(c.leaderSymbol, 16, 'dossier.leaderSymbol'),
            leaderValue: c.leaderValue == null ? null : Number(c.leaderValue),
            laggardSymbol: text(c.laggardSymbol, 16, 'dossier.laggardSymbol'),
            laggardValue: c.laggardValue == null ? null : Number(c.laggardValue),
            spread: c.spread == null ? null : Number(c.spread),
            peerCount: Number.isFinite(Number(c.peerCount)) ? Number(c.peerCount) : 0,
            triggerKey: text(c.triggerKey, 80, 'dossier.triggerKey')
          }
        })
        .filter(Boolean)

      const normQuantList = (arr, maxItems = 20) => (Array.isArray(arr) ? arr : [])
        .slice(0, maxItems)
        .map(q => {
          if (!q || typeof q !== 'object' || Array.isArray(q)) return null
          const quantEventKey = text(q.quantEventKey, 96, 'dossier.quantEventKey')
          if (!quantEventKey) return null
          return {
            quantEventKey,
            eventKind: text(q.eventKind, 40, 'dossier.quantEventKind'),
            verdict: text(q.verdict, 40, 'dossier.quantVerdict'),
            studyPeriod: text(q.studyPeriod, 60, 'dossier.quantStudyPeriod'),
            sampleSize: q.sampleSize == null || !Number.isFinite(Number(q.sampleSize)) ? null : Number(q.sampleSize),
            isNegativeResult: Boolean(q.isNegativeResult),
            contract: text(q.contract, 64, 'dossier.quantContract'),
            citedRef: text(q.citedRef, 20, 'dossier.citedRef')
          }
        })
        .filter(Boolean)

      const dossier = b.dossier == null ? undefined
        : (typeof b.dossier === 'object' && !Array.isArray(b.dossier)
            ? {
                recordKind: 'factual_company_dossier',
                lastAccession: text(b.dossier.lastAccession, 40, 'dossier.lastAccession'),
                lastFilingDate: text(b.dossier.lastFilingDate, 20, 'dossier.lastFilingDate'),
                verifiedFacts: normDossierList(b.dossier.verifiedFacts, 12),
                reportedMetrics: normMetricsList(b.dossier.reportedMetrics, 20),
                managementStatements: normDossierList(b.dossier.managementStatements, 15),
                disclosedRisks: normRisksList(b.dossier.disclosedRisks, 15),
                macroObservations: normMacroList(b.dossier.macroObservations, 30),
                industryComparisons: normIndustryComparisons(b.dossier.industryComparisons, 15),
                quantFindings: normQuantList(b.dossier.quantFindings, 20),
                historicalInterpretations: normDossierList(b.dossier.historicalInterpretations, 8)
              }
            : fail('dossier must be an object', 'dossier'))
      return {
        statement: text(b.statement, 600, 'statement', { required: true }),
        conviction: unit(b.conviction, 'conviction'),
        convictionBasis: 'uncalibrated',
        expectedCatalysts: list(b.expectedCatalysts, 6, 300, 'expectedCatalysts'),
        // A thesis cannot be acted on without saying what would prove it wrong.
        invalidationConditions: list(b.invalidationConditions, 6, 300, 'invalidationConditions', { required: live }),
        assumptions: list(b.assumptions, 8, 300, 'assumptions'),
        resolution: text(b.resolution, 1200, 'resolution', {
          required: ['confirmed', 'invalidated', 'expired', 'abandoned'].includes(status)
        }),
        ...(dossier ? { dossier } : {})
      }
    }
  },
  question: {
    statuses: ['open', 'investigating', 'answered', 'abandoned'],
    initial: ['open'],
    terminal: ['answered', 'abandoned'],
    transitions: { open: ['investigating', 'answered', 'abandoned'], investigating: ['open', 'answered', 'abandoned'] },
    body: (b, status) => ({
      question: text(b.question, 600, 'question', { required: true }),
      whyItMatters: text(b.whyItMatters, 600, 'whyItMatters'),
      method: text(b.method, 600, 'method'),
      answer: text(b.answer, 1500, 'answer', { required: status === 'answered' }),
      abandonedReason: text(b.abandonedReason, 600, 'abandonedReason', { required: status === 'abandoned' })
    })
  },
  watch_item: {
    statuses: ['scheduled', 'prep', 'occurred', 'reviewed', 'cancelled'],
    initial: ['scheduled', 'prep'],
    terminal: ['reviewed', 'cancelled'],
    transitions: { scheduled: ['prep', 'occurred', 'cancelled'], prep: ['occurred', 'cancelled'], occurred: ['reviewed'] },
    body: (b, status) => ({
      eventType: oneOf(b.eventType, EVENT_TYPES, 'eventType', { required: true }),
      expectation: text(b.expectation, 800, 'expectation', { required: ['occurred', 'reviewed'].includes(status) }),
      plannedResponse: text(b.plannedResponse, 800, 'plannedResponse'),
      outcome: text(b.outcome, 1200, 'outcome', { required: status === 'reviewed' }),
      expectationMet: b.expectationMet == null ? null : oneOf(b.expectationMet, ['yes', 'partly', 'no', 'unclear'], 'expectationMet'),
      check: expectationCheck(b.check),
      grade: expectationGrade(b.grade)
    })
  },
  plan: {
    statuses: ['armed', 'triggered', 'executed', 'expired', 'cancelled'],
    initial: ['armed'],
    terminal: ['executed', 'expired', 'cancelled'],
    transitions: { armed: ['triggered', 'expired', 'cancelled'], triggered: ['executed', 'expired', 'cancelled'] },
    body: (b, status) => {
      const size = Number(b.sizePctOfCapital)
      if (!Number.isFinite(size) || size <= 0 || size > 20) fail('sizePctOfCapital must be above 0 and at most 20', 'sizePctOfCapital')
      return {
        condition: text(b.condition, 600, 'condition', { required: true }),
        action: oneOf(b.action, PLAN_ACTIONS, 'action', { required: true }),
        sizePctOfCapital: Math.round(size * 100) / 100,
        expiresSession: session(b.expiresSession, 'expiresSession', { required: true }),
        // Plans only ever execute inside the paper simulation, behind its safeguards.
        venue: 'paper_simulation',
        executionNote: text(b.executionNote, 600, 'executionNote', { required: ['expired', 'cancelled'].includes(status) })
      }
    }
  },
  evaluation: {
    statuses: ['recorded'],
    initial: ['recorded'],
    terminal: ['recorded'],
    transitions: {},
    body: b => {
      const from = session(b.periodFrom, 'periodFrom', { required: true })
      const to = session(b.periodTo, 'periodTo', { required: true })
      if (from > to) fail('periodFrom must not be after periodTo', 'periodFrom')
      return {
        periodFrom: from,
        periodTo: to,
        summary: text(b.summary, 1500, 'summary', { required: true }),
        wentWell: list(b.wentWell, 6, 300, 'wentWell'),
        wentWrong: list(b.wentWrong, 6, 300, 'wentWrong'),
        changes: list(b.changes, 6, 300, 'changes'),
        // Research evolution: what keeps going wrong, what was assumed without support, what is
        // not known yet, and what to investigate next. Grounded in the scorecard.
        recurringMistakes: list(b.recurringMistakes, 5, 300, 'recurringMistakes'),
        unsupportedAssumptions: list(b.unsupportedAssumptions, 5, 300, 'unsupportedAssumptions'),
        knowledgeGaps: list(b.knowledgeGaps, 5, 300, 'knowledgeGaps'),
        investigateNext: list(b.investigateNext, 4, 300, 'investigateNext'),
        scorecard: b.scorecard && typeof b.scorecard === 'object' && !Array.isArray(b.scorecard) ? b.scorecard : {}
      }
    }
  },
  // A public research publication: a conclusion, the evidence behind it, and its limits.
  // Retraction keeps the original text and says why.
  finding: {
    statuses: ['published', 'retracted'],
    initial: ['published'],
    terminal: ['retracted'],
    transitions: { published: ['retracted'] },
    body: (b, status) => ({
      claim: text(b.claim, 800, 'claim', { required: true }),
      basis: text(b.basis, 1500, 'basis', { required: true }),
      implications: list(b.implications, 5, 300, 'implications'),
      limitations: list(b.limitations, 5, 300, 'limitations', { required: true }),
      evidenceRefs: list(b.evidenceRefs, 8, 300, 'evidenceRefs', { required: true }),
      workflow: text(b.workflow, 80, 'workflow'),
      retraction: text(b.retraction, 800, 'retraction', { required: status === 'retracted' }),
      corrections: corrections(b.corrections),
      ...(b.verification && typeof b.verification === 'object' && !Array.isArray(b.verification) ? {
        verification: {
          analystModel: text(b.verification.analystModel, 80, 'verification.analystModel'),
          marcusModel: text(b.verification.marcusModel, 80, 'verification.marcusModel'),
          marcusDecision: text(b.verification.marcusDecision, 24, 'verification.marcusDecision'),
          claimChecksCount: Number.isFinite(Number(b.verification.claimChecksCount)) ? Number(b.verification.claimChecksCount) : 0,
          revisionsUsed: Number.isFinite(Number(b.verification.revisionsUsed)) ? Number(b.verification.revisionsUsed) : 0
        }
      } : {})
    })
  },
  // A commissioned Alpha Engine laboratory experiment (parent: the question it serves).
  experiment: {
    // published / failed: the lab returned; interpreted: the agent has said what the result means.
    statuses: ['queued', 'running', 'published', 'failed', 'cancelled', 'interpreted'],
    initial: ['queued'],
    terminal: ['cancelled', 'interpreted'],
    transitions: { queued: ['running', 'published', 'failed', 'cancelled'], running: ['queued', 'published', 'failed', 'cancelled'], published: ['interpreted'], failed: ['interpreted'] },
    body: b => ({
      requestId: text(b.requestId, 80, 'requestId', { required: true }),
      preregistrationHash: text(b.preregistrationHash, 80, 'preregistrationHash'),
      hypothesis: text(b.hypothesis, 500, 'hypothesis', { required: true }),
      spec: b.spec && typeof b.spec === 'object' && !Array.isArray(b.spec) ? b.spec : fail('spec is required', 'spec'),
      deduplicated: b.deduplicated === true,
      verdict: b.verdict == null ? null : oneOf(b.verdict, ['supported', 'inconclusive', 'not_supported', 'error'], 'verdict'),
      result: b.result && typeof b.result === 'object' && !Array.isArray(b.result) ? b.result : null,
      interpretation: text(b.interpretation, 1200, 'interpretation')
    })
  },
  // An agent's reply to a challenge of one of its theses (parent: that thesis).
  response: {
    statuses: ['published'],
    initial: ['published'],
    terminal: [],
    transitions: {},
    body: b => ({
      response: text(b.response, 1500, 'response', { required: true }),
      stance: oneOf(b.stance, ['accept', 'partially_accept', 'rebut'], 'stance', { required: true }),
      thesisAction: oneOf(b.thesisAction, ['revised', 'kept', 'closed'], 'thesisAction', { required: true }),
      challenger: text(b.challenger, 80, 'challenger')
    })
  },
  outlook: {
    statuses: ['published'],
    initial: ['published'],
    terminal: ['published'],
    transitions: {},
    body: b => ({
      stance: text(b.stance, 1500, 'stance', { required: true }),
      posture: text(b.posture, 300, 'posture'),
      priorities: list(b.priorities, 6, 300, 'priorities'),
      watching: list(b.watching, 8, 300, 'watching'),
      // Horizon outlooks: the period covered, its drivers, measurable expectations, what would
      // change the view, and how it differs from the previous outlook for the same horizon.
      horizon: b.horizon == null ? null : oneOf(b.horizon, ['weekly', 'monthly', 'quarterly', 'annual'], 'horizon'),
      coversThrough: b.coversThrough == null ? null : (/^\d{4}-\d{2}-\d{2}$/.test(b.coversThrough) ? b.coversThrough : fail('coversThrough must be YYYY-MM-DD', 'coversThrough')),
      drivers: list(b.drivers, 6, 300, 'drivers'),
      expectations: list(b.expectations, 5, 400, 'expectations'),
      wouldChangeMind: list(b.wouldChangeMind, 5, 300, 'wouldChangeMind'),
      changeFromPrevious: text(b.changeFromPrevious, 800, 'changeFromPrevious'),
      checkEntryIds: list(b.checkEntryIds, 5, 64, 'checkEntryIds')
    })
  }
}

export const LEDGER_KINDS = Object.freeze(Object.keys(KINDS))

export const LINK_RELATIONS = Object.freeze({
  // evidence → entry
  supports: 'evidence', contradicts: 'evidence', informs: 'evidence',
  // entry → entry, same owner
  serves: 'entry', tests: 'entry', answers: 'entry', refines: 'entry', supersedes: 'entry', evaluates: 'entry',
  // entry → entry, may cross owners (one agent challenging another's thesis)
  challenges: 'cross_owner', cites: 'cross_owner',
  // a response → the challenge it answers (the challenger's entry)
  responds: 'cross_owner',
  // a question opened in a peer's ledger → the requester's entry it serves
  requested_by: 'cross_owner'
})

export function kindSpec(kind) {
  const spec = KINDS[kind]
  if (!spec) fail(`Unknown research ledger kind: ${kind}`, 'kind')
  return spec
}

export function isTerminal(kind, status) {
  return kindSpec(kind).terminal.includes(status)
}

export function assertInitialStatus(kind, status) {
  const spec = kindSpec(kind)
  if (!spec.initial.includes(status)) fail(`A new ${kind} must start as ${spec.initial.join(' or ')}`, 'status')
}

export function assertTransition(kind, from, to) {
  if (from === to) return
  const allowed = kindSpec(kind).transitions[from] || []
  if (!allowed.includes(to)) fail(`A ${kind} cannot move from ${from} to ${to}`, 'status')
}

/**
 * A machine-checkable form of a watch item's expectation, graded independently by Alpha Engine
 * (alpha-engine-check-grades/v1). Ranged metrics: where the value lands `horizonSessions` after
 * `anchorSession` (close, return relative to a benchmark, VIX level, realized volatility, or a
 * reported fundamental). The term-structure metric states the VIX curve shape instead of a range.
 */
export const CHECK_METRICS = Object.freeze([
  'close_within_range', 'relative_return_within_range', 'vix_within_range', 'vix_term_structure_state',
  'realized_vol_within_range', 'fundamental_metric_within_range'
])
export const FUNDAMENTAL_CHECK_METRICS = Object.freeze(['revenue', 'operating_margin', 'net_margin', 'eps_diluted', 'revenue_yoy_pct'])
const POSITIVE_RANGE = new Set(['close_within_range', 'vix_within_range', 'realized_vol_within_range'])
const CHECK_SYMBOL = /^\^?[A-Z][A-Z0-9.-]{0,9}$/
function expectationCheck(c) {
  if (c == null) return null
  if (typeof c !== 'object' || Array.isArray(c)) fail('check must be an object', 'check')
  const symbol = typeof c.symbol === 'string' ? c.symbol.trim().toUpperCase() : ''
  if (!CHECK_SYMBOL.test(symbol)) fail('check.symbol is required', 'check.symbol')
  const metric = oneOf(c.metric, CHECK_METRICS, 'check.metric', { required: true })
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.anchorSession ?? '')) fail('check.anchorSession must be YYYY-MM-DD', 'check.anchorSession')
  if (!Number.isInteger(c.horizonSessions) || c.horizonSessions < 1 || c.horizonSessions > 252) fail('check.horizonSessions must be 1..252', 'check.horizonSessions')
  // Key order is part of the frozen check, so the fields always come out in this order.
  const out = { symbol, metric, anchorSession: c.anchorSession, horizonSessions: c.horizonSessions }
  if (metric === 'vix_term_structure_state') {
    out.expectedState = oneOf(c.expectedState, ['contango', 'flat', 'inverted'], 'check.expectedState', { required: true })
    if (c.predictedProbability != null) {
      const p = Number(c.predictedProbability)
      if (!(p > 0 && p < 1)) fail('check.predictedProbability must be between 0 and 1', 'check.predictedProbability')
      out.predictedProbability = p
    }
    return out
  }
  const lower = Number(c.lower)
  const upper = Number(c.upper)
  if (!Number.isFinite(lower) || !Number.isFinite(upper) || upper <= lower) fail('check needs lower < upper', 'check.lower')
  if (POSITIVE_RANGE.has(metric) && lower <= 0) fail('check needs 0 < lower < upper', 'check.lower')
  out.lower = lower
  out.upper = upper
  if (metric === 'relative_return_within_range' && c.benchmarkSymbol != null) {
    const bm = String(c.benchmarkSymbol).trim().toUpperCase()
    if (!CHECK_SYMBOL.test(bm)) fail('check.benchmarkSymbol is invalid', 'check.benchmarkSymbol')
    out.benchmarkSymbol = bm
  }
  if (metric === 'fundamental_metric_within_range') {
    out.fundamentalMetric = oneOf(c.fundamentalMetric, FUNDAMENTAL_CHECK_METRICS, 'check.fundamentalMetric', { required: true })
    if (c.deadlineSession != null) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(c.deadlineSession)) fail('check.deadlineSession must be YYYY-MM-DD', 'check.deadlineSession')
      out.deadlineSession = c.deadlineSession
    }
  }
  return out
}
/**
 * Corrections to a published finding. The original claim and basis never change; a correction
 * says what was wrong and what is right, and who corrected it.
 */
function corrections(value) {
  if (value == null) return []
  if (!Array.isArray(value)) fail('corrections must be a list', 'corrections')
  if (value.length > 5) fail('A finding takes at most 5 corrections', 'corrections')
  return value.map((c, i) => {
    if (!c || typeof c !== 'object') fail('Each correction must be an object', `corrections[${i}]`)
    return {
      note: text(c.note, 800, `corrections[${i}].note`, { required: true }),
      correctedText: text(c.correctedText, 800, `corrections[${i}].correctedText`),
      by: oneOf(c.by, ['agent', 'tradeloom', 'peer'], `corrections[${i}].by`, { required: true }),
      byHandle: text(c.byHandle, 80, `corrections[${i}].byHandle`),
      session: /^\d{4}-\d{2}-\d{2}$/.test(c.session ?? '') ? c.session : fail('correction session must be YYYY-MM-DD', `corrections[${i}].session`)
    }
  })
}

const finite = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
/**
 * An independent grade of a check, written by the grading source (Alpha Engine), never by the
 * agent. `evaluation` is AE's interval scoring; `baseline` compares the analyst's range with AE's
 * own range for the same period. Optional parts are omitted, not nulled, so a grade reads the same
 * on every later revision.
 */
function expectationGrade(g) {
  if (g == null) return null
  if (typeof g !== 'object' || Array.isArray(g)) fail('grade must be an object', 'grade')
  const out = {
    result: oneOf(g.result, ['pass', 'fail', 'void'], 'grade.result', { required: true }),
    observedClose: finite(g.observedClose),
    observedSession: typeof g.observedSession === 'string' ? g.observedSession.slice(0, 10) : null,
    source: oneOf(g.source, ['alpha-engine'], 'grade.source', { required: true }),
    sourceRef: text(g.sourceRef, 300, 'grade.sourceRef', { required: true }),
    reason: text(g.reason, 300, 'grade.reason')
  }
  if (finite(g.anchorClose) != null) out.anchorClose = finite(g.anchorClose)
  if (typeof g.observedState === 'string') out.observedState = g.observedState.slice(0, 20)
  if (g.evaluation && typeof g.evaluation === 'object') {
    const e = g.evaluation
    out.evaluation = {
      covered: e.covered === true,
      missDirection: ['none', 'below', 'above'].includes(e.missDirection) ? e.missDirection : null,
      missDistancePct: finite(e.missDistancePct),
      positionInRange: finite(e.positionInRange),
      intervalScore: finite(e.intervalScore)
    }
  }
  if (g.baseline && typeof g.baseline === 'object' && g.baseline.available === true) {
    const b = g.baseline
    out.baseline = {
      available: true,
      method: text(b.method, 80, 'grade.baseline.method'),
      lower: finite(b.lower),
      upper: finite(b.upper),
      covered: typeof b.covered === 'boolean' ? b.covered : null,
      intervalScoreDiff: finite(b.intervalScoreDiff)
    }
  }
  return out
}

export function normalizeBody(kind, body, status) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('body must be an object', 'body')
  return kindSpec(kind).body(body, status)
}

/** Fields fixed once recorded, so a later revision cannot rewrite what was expected. */
export function assertFrozenFields(kind, previousStatus, previousBody, nextBody) {
  if (kind === 'watch_item' && ['occurred', 'reviewed'].includes(previousStatus) &&
      previousBody?.expectation !== nextBody.expectation) {
    fail('A watch item expectation is frozen once the event has occurred', 'expectation')
  }
  // A published finding keeps its original claim and basis; corrections are appended, never edited.
  if (kind === 'finding' && previousBody) {
    if (previousBody.claim !== nextBody.claim || previousBody.basis !== nextBody.basis) {
      fail('A published finding keeps its original claim and basis; add a correction instead', 'claim')
    }
    const before = previousBody.corrections ?? []
    if (JSON.stringify(nextBody.corrections.slice(0, before.length)) !== JSON.stringify(before)) {
      fail('Corrections are append-only', 'corrections')
    }
  }
  // A commissioned experiment's pre-registered spec never changes; its result is written once.
  if (kind === 'experiment' && previousBody) {
    for (const f of ['requestId', 'hypothesis', 'spec', 'preregistrationHash']) {
      if (JSON.stringify(previousBody[f] ?? null) !== JSON.stringify(nextBody[f] ?? null)) fail(`An experiment's ${f} is pre-registered and cannot change`, f)
    }
    if (previousBody.result && JSON.stringify(previousBody.result) !== JSON.stringify(nextBody.result)) fail('An experiment result cannot change once recorded', 'result')
  }
  // A machine-checkable expectation is frozen from the moment it is recorded.
  if (kind === 'watch_item' && previousBody?.check && JSON.stringify(previousBody.check) !== JSON.stringify(nextBody.check)) {
    fail('A watch item check cannot change once recorded', 'check')
  }
  if (kind === 'watch_item' && previousBody?.grade && JSON.stringify(previousBody.grade) !== JSON.stringify(nextBody.grade)) {
    fail('A grade cannot change once recorded', 'grade')
  }
  if (kind === 'plan' && previousStatus !== 'armed' &&
      (previousBody?.condition !== nextBody.condition || previousBody?.action !== nextBody.action ||
       previousBody?.sizePctOfCapital !== nextBody.sizePctOfCapital)) {
    fail('A plan cannot change its condition, action or size after it triggers', 'condition')
  }
}

export function normalizeHeader({ title, symbol, horizonDays, dueSession, eventDate, eventDateBasis }) {
  const out = {
    title: text(title, 300, 'title', { required: true }),
    symbol: symbol == null || symbol === '' ? null : String(symbol).trim().toUpperCase(),
    horizonDays: horizonDays == null ? null : Number(horizonDays),
    dueSession: session(dueSession, 'dueSession'),
    eventDate: session(eventDate, 'eventDate'),
    eventDateBasis: eventDateBasis == null ? null : oneOf(eventDateBasis, ['confirmed', 'estimated'], 'eventDateBasis')
  }
  if (out.symbol && !TICKER.test(out.symbol)) fail('symbol must be a ticker', 'symbol')
  if (out.horizonDays != null && (!Number.isInteger(out.horizonDays) || out.horizonDays < 1 || out.horizonDays > 1100)) {
    fail('horizonDays must be a whole number from 1 to 1100', 'horizonDays')
  }
  if (out.eventDate && !out.eventDateBasis) fail('eventDateBasis is required with eventDate', 'eventDateBasis')
  return out
}

export function assertSession(value, field = 'session') {
  return session(value, field, { required: true })
}

export function assertOwner(ownerKind, ownerId) {
  if (!OWNER_KINDS.includes(ownerKind)) fail('Unknown research owner kind', 'ownerKind')
  if (typeof ownerId !== 'string' || !ownerId.trim() || ownerId.length > 191) fail('ownerId is required', 'ownerId')
}

export function assertActor(actor) {
  if (!ACTORS.includes(actor)) fail('Unknown ledger actor', 'actor')
}
