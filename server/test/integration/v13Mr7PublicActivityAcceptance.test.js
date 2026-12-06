import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { ensurePlatformFleet, platformFleetIds } from '../../src/services/platformFleetService.js'
import { adoptPlatformPersonalities } from '../../src/services/community/platformPersonalities.js'
import { getPublicProfileDetail, listPublicProfileDirectory } from '../../src/services/community/profileViewService.js'
import { clearPlatformResultsCache, getPlatformResult, listPlatformResults } from '../../src/services/platformResultsService.js'
import { EVALUATION_KINDS, EVALUATION_OUTCOMES, recordBotEvaluation } from '../../src/services/fleet/botEvaluationService.js'

const templates = JSON.parse(
  readFileSync(new URL('../../prisma/seeds/bot-templates.json', import.meta.url), 'utf8')
)

const stubEngine = {
  async getDailyBars() {
    return { bars: [['2026-11-27', 100, 101, 99, 100, 1_500_000]] }
  },
}

describe('MR7 public activity heartbeats & v1.3 acceptance', () => {
  it('exposes curated universes, broadcasting flags, and durable BotEvaluation heartbeats across zero-trade and active programs', async () => {
    clearPlatformResultsCache()
    const db = createMemoryPrisma()
    for (const t of templates) await db.botTemplate.create({ data: t })
    await ensurePlatformFleet({ prismaClient: db })
    await adoptPlatformPersonalities({ prismaClient: db, apply: true, now: new Date('2026-11-27T21:00:00Z') })

    await recordBotEvaluation({
      prismaClient: db,
      botId: 'bot_platform_ai_eleanor',
      portfolioId: 'port_platform_ai_eleanor',
      session: '2026-11-27',
      evaluationKind: EVALUATION_KINDS.SCHEDULED_AI_CLOSE,
      outcome: EVALUATION_OUTCOMES.HOLD,
      reasonCode: 'cadence_not_due',
      humanSummary: 'Weekly schedule not due on mid-week session',
      symbolsEvaluated: ['MSFT', 'AAPL'],
      evaluatedAt: new Date('2026-11-27T21:30:00Z'),
    })

    const alphaIds = platformFleetIds('tmpl_alpha_research')
    await recordBotEvaluation({
      prismaClient: db,
      botId: alphaIds.botId,
      portfolioId: alphaIds.portfolioId,
      session: '2026-11-27',
      evaluationKind: EVALUATION_KINDS.SCHEDULED_RULE,
      outcome: EVALUATION_OUTCOMES.RESEARCH_UNAVAILABLE,
      reasonCode: 'alpha_pipeline_disabled',
      humanSummary: 'Checked 8 curated symbols; external Alpha Pipeline disabled',
      symbolsEvaluated: ['AAPL', 'MSFT', 'NVDA'],
      evaluatedAt: new Date(Date.now() + 1000),
    })

    const dir = await listPublicProfileDirectory({ prismaClient: db })
    const aiProfiles = dir.profiles.filter((p) => p.profileKind === 'platform_personality' && !p.handle.includes('-'))
    expect(aiProfiles.length).toBeGreaterThanOrEqual(8)
    for (const prof of dir.profiles) {
      expect(prof.broadcasting).toBe(true)
      expect(Array.isArray(prof.symbols)).toBe(true)
      expect(prof.symbols.length).toBeGreaterThan(0)
    }

    const eleanorDir = dir.profiles.find((p) => p.handle === 'eleanor')
    expect(eleanorDir.latestEvaluation).toMatchObject({
      session: '2026-11-27',
      reasonCode: 'cadence_not_due',
      // Public wording; the technical summary stays in the database for Admin.
      humanSummary: 'Not a scheduled trading day for this bot.',
    })
    expect(eleanorDir.lastEvaluationAt).toBeTruthy()

    const eleanorDetail = await getPublicProfileDetail('eleanor', { prismaClient: db, engine: stubEngine })
    expect(eleanorDetail.profile.broadcasting).toBe(true)
    expect(eleanorDetail.latestEvaluation.reasonCode).toBe('cadence_not_due')
    expect(eleanorDetail.recentEvaluations).toHaveLength(1)
    expect(eleanorDetail.profile.passwordHash).toBeUndefined()

    const resultsList = await listPlatformResults({ prismaClient: db, engine: stubEngine, useCache: false })
    expect(resultsList.bots).toHaveLength(15)
    const alphaSummary = resultsList.bots.find((b) => b.templateId === 'tmpl_alpha_research')
    expect(alphaSummary.latestEvaluation.outcome).toBe('research_unavailable')
    expect(alphaSummary.symbols.length).toBeGreaterThan(1)

    const alphaDetail = await getPlatformResult('tmpl_alpha_research', { prismaClient: db, engine: stubEngine })
    expect(alphaDetail.recentEvaluations).toHaveLength(1)
    expect(alphaDetail.activity[0]).toMatchObject({
      summary: 'Alpha Engine research was unavailable, so it did not trade.',
      reason: 'alpha_pipeline_disabled',
    })
  })
})
