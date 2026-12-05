import { describe, expect, it } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import {
  EVALUATION_KINDS,
  EVALUATION_OUTCOMES,
  hasRecordedEvaluation,
  recordBotEvaluation,
} from '../../src/services/fleet/botEvaluationService.js'

describe('MR1 durable BotEvaluation deduplication', () => {
  it('deduplicates repeated evaluations for the same bot, kind, session, and symbolScope', async () => {
    const db = createMemoryPrisma()
    const base = {
      prismaClient: db,
      botId: 'bot_1',
      portfolioId: 'port_1',
      session: '2026-12-02',
      evaluationKind: EVALUATION_KINDS.SCHEDULED_RULE,
      symbolScope: 'spy',
      symbolsEvaluated: ['spy'],
    }

    await recordBotEvaluation({
      ...base,
      outcome: EVALUATION_OUTCOMES.BLOCKED_BY_RISK,
      reasonCode: 'position_size',
      humanSummary: 'Position size $732.92 exceeds 10% cap ($500.00)',
    })
    await recordBotEvaluation({
      ...base,
      outcome: EVALUATION_OUTCOMES.BLOCKED_BY_RISK,
      reasonCode: 'position_size',
      humanSummary: 'Position size $732.92 exceeds 10% cap ($500.00)',
    })

    const rows = await db.botEvaluation.findMany({ where: { botId: 'bot_1' } })
    expect(rows).toHaveLength(1)
    expect(rows[0].symbolScope).toBe('SPY')
    expect(rows[0].symbolsEvaluated).toEqual(['SPY'])
    expect(await hasRecordedEvaluation(base)).toBe(true)
    expect(await hasRecordedEvaluation({ ...base, session: '2026-12-03' })).toBe(false)
  })

  it('stores distinct records across different symbols and evaluation kinds', async () => {
    const db = createMemoryPrisma()
    await recordBotEvaluation({
      prismaClient: db,
      botId: 'bot_ai',
      portfolioId: 'port_ai',
      session: '2026-12-02',
      evaluationKind: EVALUATION_KINDS.SCHEDULED_AI_CLOSE,
      symbolScope: 'UNIVERSE',
      symbolsEvaluated: ['SPY', 'QQQ'],
      outcome: EVALUATION_OUTCOMES.HOLD,
      reasonCode: 'no_actionable_signal',
      humanSummary: 'Reviewed universe: hold',
    })
    await recordBotEvaluation({
      prismaClient: db,
      botId: 'bot_ai',
      portfolioId: 'port_ai',
      session: '2026-12-02',
      evaluationKind: EVALUATION_KINDS.SCHEDULED_AI_OPEN,
      symbolScope: 'UNIVERSE',
      symbolsEvaluated: ['SPY', 'QQQ'],
      outcome: EVALUATION_OUTCOMES.SKIPPED_STALE_DATA,
      reasonCode: 'stale_market_data',
      humanSummary: 'Stale market data',
    })

    expect(await db.botEvaluation.count({ where: { botId: 'bot_ai' } })).toBe(2)
  })
})
