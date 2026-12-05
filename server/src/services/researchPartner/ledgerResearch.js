/**
 * Research Partners in the shared research domain: the same longitudinal workflow the AI
 * personalities run (agenda, investigation, horizon outlooks, watch items graded by Alpha Engine,
 * corrections, self-evaluation, history), driven by the partner's current mandate.
 *
 * - Owner-only: everything stays in the partner's own ledger and is never published.
 * - Evidence comes only through the consolidated Alpha Engine gateway (plus filing metadata).
 * - Model calls are billed to the owner's Research Partner budget (user, partner and platform caps).
 * - Research only: no orders, sizing or schedules; paper simulation is unchanged.
 */
import prisma from '../../loaders/prisma.js'
import { engineClient } from '../../clients/engine.js'
import { getProvider } from '../ai/providers/providerRegistry.js'
import { createEntry, reviseEntry } from '../researchLedger/ledger.js'
import { getResearchOutlook, runView } from '../researchLedger/outlook.js'
import { researchHistory } from '../researchLedger/history.js'
import { runOwnerResearchSession } from '../researchWorkflows/runner.js'
import { partnerProfile } from '../researchWorkflows/owners.js'
import { createResearchUsageGovernor } from './usageGovernor.js'
import { validateMandate } from './mandate.js'
import { ResearchPartnerNotFoundError } from './repository.js'

const OWNER = 'research_partner'
const CADENCE = Object.freeze({ short: 'weekly', medium: 'monthly', long: 'quarterly' })

function easternSession(now) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/**
 * Keeps one active objective per mandate version: a new mandate pauses the previous objective
 * (its research stays in the record) and opens one for the new objective.
 */
export async function ensureMandateObjective({ partner, mandate, version, session, prismaClient = prisma }) {
  const key = `${OWNER}:${partner.id}:objective:mandate-v${version}`
  const { entry } = await createEntry({
    ownerKind: OWNER, ownerId: partner.id, kind: 'objective', status: 'active', session, actor: 'mandate',
    title: mandate.objective.slice(0, 300), naturalKey: key,
    body: {
      question: mandate.objective.slice(0, 600),
      rationale: mandate.hypotheses.length ? `Owner hypotheses to test: ${mandate.hypotheses.join(' | ')}`.slice(0, 1200) : null,
      successCriteria: ['Findings that state what the evidence establishes for the objective, with limits',
        'Each owner hypothesis recorded as a thesis or question and tested against evidence'],
      reviewCadence: CADENCE[mandate.preferences.horizon] ?? 'monthly'
    },
    reason: `Mandate version ${version}`
  }, { prismaClient })
  const stale = await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind: OWNER, ownerId: partner.id, kind: 'objective', status: 'active', NOT: { id: entry.id } }
  })
  for (const o of stale) {
    await reviseEntry({ entryId: o.id, expectedRevision: o.currentRevision, session, actor: 'mandate', status: 'paused',
      body: {}, reason: `Superseded by mandate version ${version}` }, { prismaClient }).catch(() => null)
  }
  return entry
}

/** Adapts the Research Partner usage governor to the shared guarded model call. */
function partnerGovernor(governor, partner) {
  return {
    enabled: () => governor.enabled(),
    reserve: ({ jobKey, model }) => governor.reserve({ userId: partner.userId, partnerId: partner.id, jobKey: `ledger:${jobKey}`, model }),
    settle: (reservation, outcome) => governor.settle(reservation, outcome)
  }
}

export function createPartnerLedgerResearch({
  db = prisma, governor = createResearchUsageGovernor(), provider = null, engine = engineClient,
  env = process.env, clock = () => new Date()
} = {}) {
  async function owned(userId, partnerId) {
    const partner = await db.researchPartner.findFirst({ where: { id: partnerId, userId, status: { not: 'archived' } } })
    if (!partner) throw new ResearchPartnerNotFoundError()
    return partner
  }

  return {
    /** Runs today's session (at most once per market session) for the owner's partner. */
    async run(userId, partnerId) {
      if (!governor.enabled()) {
        const err = new Error('Research Partner AI is not enabled')
        err.statusCode = 503
        throw err
      }
      const partner = await owned(userId, partnerId)
      const row = await db.researchMandateVersion.findFirst({ where: { partnerId, version: partner.currentMandateVersion } })
      if (!row) throw Object.assign(new Error('This partner has no mandate yet'), { statusCode: 409, name: 'ResearchPartnerConflictError' })
      const mandate = validateMandate(row.content)
      if (!mandate.watchlist.length) throw Object.assign(new Error('Add at least one symbol to the mandate watch list first'), { statusCode: 409, name: 'ResearchPartnerConflictError' })
      const session = (await engine.getResearchConsole?.('summary').catch(() => null))?.lifecycle?.market_session ?? easternSession(clock())
      await ensureMandateObjective({ partner, mandate, version: row.version, session, prismaClient: db })
      const run = await runOwnerResearchSession({
        profile: partnerProfile(partner, mandate), session, engine, provider: provider ?? getProvider('openai'),
        governor: partnerGovernor(governor, partner), prismaClient: db, env, force: false,
        model: env.RESEARCH_PARTNER_MODEL || 'gpt-4o-mini'
      })
      return runView(run)
    },

    /** The partner's research record: ledger state, recent sessions and its history. */
    async view(userId, partnerId) {
      await owned(userId, partnerId)
      const [state, runs, history] = await Promise.all([
        getResearchOutlook({ ownerKind: OWNER, ownerId: partnerId }, { prismaClient: db, now: clock() }),
        db.researchRun.findMany({ where: { ownerKind: OWNER, ownerId: partnerId }, orderBy: { createdAt: 'desc' }, take: 6 }),
        researchHistory({ ownerKind: OWNER, ownerId: partnerId, limit: 80 }, { prismaClient: db })
      ])
      return { ...state, sessions: runs.map(runView), history, enabled: governor.enabled() }
    }
  }
}
