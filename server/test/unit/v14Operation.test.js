import { afterEach, describe, expect, it, vi } from 'vitest'
import { OpenAIProvider } from '../../src/services/ai/providers/openAiProvider.js'
import { currentSimSession, resetSimSessionCache, simulationConfig } from '../../src/services/simulationService.js'
import { executionSession, publicPaperInstruction } from '../../src/services/botAccountingService.js'
import { hasRecordedEvaluation } from '../../src/services/fleet/botEvaluationService.js'
import { engineClient } from '../../src/clients/engine.js'
import { runAiPaperFleet } from '../../src/jobs/aiPaperFleetJob.js'
import { resolvePersonalTraderLifecycle } from '../../src/services/ai/personalAiTraderService.js'
import { getPlatformFleetOverview } from '../../src/services/platformFleetService.js'

afterEach(() => { vi.unstubAllGlobals(); resetSimSessionCache() })
describe('v1.4 operational regressions', () => {
  it('instructs JSON output even for a planning prompt with no JSON keyword', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '{"requests":[]}' } }], usage: { total_tokens: 1 } }) }))
    vi.stubGlobal('fetch', fetch)
    const result = await new OpenAIProvider({ apiKey: 'test-only' }).completeStructured({ systemPrompt: 'Plan your investigation.', userPrompt: 'Look at these candidates.' })
    expect(result.structured).toEqual({ requests: [] })
    const payload = JSON.parse(fetch.mock.calls[0][1].body)
    expect(payload.messages[0].content).toContain('Return a valid JSON object only.')
    expect(payload.response_format.type).toBe('json_object')
  })
  it('refreshes stale cached daily sessions immediately after ingestion', async () => {
    const config = simulationConfig({ BROKER_MODE: 'simulated', SIM_REPLAY_SESSION: 'latest' })
    const engine = { getSessionClose: vi.fn().mockResolvedValueOnce({ session: '2026-12-03' }).mockResolvedValueOnce({ session: '2026-12-04' }) }
    expect(await currentSimSession({ config, engine, now: Date.parse('2026-12-04T22:02:00Z') })).toBe('2026-12-03')
    expect(await currentSimSession({ config, engine, now: Date.parse('2026-12-04T22:02:30Z') })).toBe('2026-12-04')
    expect(engine.getSessionClose).toHaveBeenCalledTimes(2)
  })
  it('retains the distinction between a healthy publication with no signal and missing research', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ found: false, reason: 'no_signal', publicationId: 'pub_v14', marketDate: '2026-12-04' }) })))
    expect(await engineClient.locateResearchPrediction('V14', 'v14-test', { includeUnavailable: true })).toMatchObject({ found: false, reason: 'no_signal', publicationId: 'pub_v14' })
    expect(await engineClient.locateResearchPrediction('V14', 'v14-test')).toBeNull()
  })
  it('uses the new-model execution event session without rewriting legacy attribution', () => {
    const row = { simSession: '2026-12-03', simulationContractVersion: 1, simulationEventAt: new Date('2026-12-04T14:30:00Z'), filledAt: new Date('2026-12-04T22:03:00Z') }
    expect(executionSession(row)).toBe('2026-12-04')
    expect(executionSession({ ...row, simulationContractVersion: null })).toBe('2026-12-03')
  })
  it('rechecks a missing dependency without re-running completed daily decisions', async () => {
    const args = { botId: 'b', evaluationKind: 'scheduled_rule', session: '2026-12-04', terminalOnly: true }
    for (const outcome of ['research_unavailable', 'skipped_stale_data', 'error']) {
      expect(await hasRecordedEvaluation({ ...args, prismaClient: { botEvaluation: { findUnique: async () => ({ id: 'e', outcome }) } } })).toBe(false)
    }
    expect(await hasRecordedEvaluation({ ...args, prismaClient: { botEvaluation: { findUnique: async () => ({ id: 'e', outcome: 'no_qualified_signal' }) } } })).toBe(true)
  })
  it('never exposes private cancellation text or execution metadata in public instructions', () => {
    const row = { id: 'order', ticker: 'SPY', direction: 'buy', quantity: 1, status: 'cancelled', cancelReason: 'private user explanation', userId: 'secret-owner', metadata: { token: 'secret' } }
    expect(JSON.stringify(publicPaperInstruction(row))).not.toMatch(/secret|private user/)
    expect(publicPaperInstruction(row).reason).toBe('order_cancelled')
  })
  it('classifies disabled personal AI and failed research accurately in the fleet close job and retries transient prior evaluations', async () => {
    const evals = new Map([
      ['bot_personal_ai_u1', { id: 'ev_stale', outcome: 'skipped_stale_data' }],
      ['bot_platform_ai_maya', { id: 'ev_err', outcome: 'error' }]
    ])
    const upserts = []
    const prismaClient = {
      botEvaluation: {
        findUnique: async ({ where }) => evals.get(where.botId_evaluationKind_session_symbolScope.botId) ?? null,
        upsert: async ({ create }) => { upserts.push(create); return create }
      }
    }
    const bots = [
      { id: 'bot_personal_ai_u1', userId: 'u1', portfolioId: 'p1', templateId: 'tmpl_ai_stock_trader', enabled: true, config: { mode: 'paper', universe: { symbols: ['SPY'] } }, portfolio: { id: 'p1', environment: 'internal_sim', status: 'active' } },
      { id: 'bot_platform_ai_maya', userId: 'usr_platform_ai_maya', portfolioId: 'p2', templateId: 'tmpl_ai_stock_trader', enabled: true, config: { mode: 'paper', universe: { symbols: ['NVDA'] } }, portfolio: { id: 'p2', environment: 'internal_sim', status: 'active' } }
    ]
    await runAiPaperFleet({
      pass: 'close',
      now: new Date('2026-12-04T23:30:00Z'),
      prismaClient,
      listBots: async () => bots,
      settlePaperOrders: async () => ({ ok: true }),
      settle: async () => ({ filledExecutions: [] }),
      researchPersonal: async () => ({ ok: true, skipped: true, reason: 'personal_ai_spending_not_enabled' }),
      researchFlagship: async () => ({ ok: true, skipped: true, reason: 'research_failed', detail: 'OpenAI API: bad request' }),
      runScheduledResearch: async () => ({ ok: true })
    })
    const personal = upserts.find(row => row.botId === 'bot_personal_ai_u1')
    const maya = upserts.find(row => row.botId === 'bot_platform_ai_maya')
    expect(personal).toMatchObject({ outcome: 'provider_disabled', reasonCode: 'personal_ai_spending_not_enabled' })
    expect(maya).toMatchObject({ outcome: 'error', reasonCode: 'research_failed' })
    expect(maya.humanSummary).toContain('OpenAI API: bad request')
  })
  it('distinguishes disabled Personal AI from enabled Personal AI and surfaces it in fleet overview dependencies', async () => {
    const disabled = resolvePersonalTraderLifecycle({ bot: { enabled: true }, env: { ENABLE_USER_AI_TRADERS: 'false', ENABLE_AI_PAID_CALLS: 'true', AI_USER_TRADER_MONTHLY_BUDGET_CENTS: '50', AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS: '500' } })
    expect(disabled.state).toBe('paused_spending_gate')
    expect(disabled.badge).toBe('Saved · Personal AI disabled')
    expect(disabled.spendingGateActive).toBe(true)

    const enabled = resolvePersonalTraderLifecycle({ bot: { enabled: true }, env: { ENABLE_USER_AI_TRADERS: 'true', ENABLE_AI_PAID_CALLS: 'true', AI_USER_TRADER_MONTHLY_BUDGET_CENTS: '50', AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS: '500' } })
    expect(enabled.state).toBe('awaiting_next_close_research')
    expect(enabled.spendingGateActive).toBe(false)

    const overview = await getPlatformFleetOverview({
      prismaClient: {
        bot: { findMany: async () => [] },
        user: { findMany: async () => [] },
        botEvent: { findMany: async () => [] }
      },
      env: { ENABLE_USER_AI_TRADERS: 'false', AI_USER_TRADER_MONTHLY_BUDGET_CENTS: '0', ENABLE_AI_PAID_CALLS: 'true', ENABLE_FLAGSHIP_STOCK_TRADER: 'true', ALPHA_PIPELINE_ENABLED: 'true' }
    })
    expect(overview.dependencies).toMatchObject({ userAiTradersEnabled: false, userAiBudgetConfigured: false, paidCallsEnabled: true, flagshipEnabled: true, alphaPipelineEnabled: true })
  })
})
