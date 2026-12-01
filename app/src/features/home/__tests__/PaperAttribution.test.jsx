import { describe, expect, it } from 'vitest'
import { executionSourceLabel, normalizeExecution } from '../../../api/services/botDashboardService'

describe('paper activity attribution', () => {
  it.each([
    [{ origin: 'manual', sourceType: 'MANUAL' }, 'Manual'],
    [{ botId: 'agent', sourceType: 'AI_FORWARD' }, 'Agents'],
    [{ botId: 'rule', sourceType: 'CUSTOM_RULE' }, 'Rules'],
    [{ botId: 'rule', bot: { botType: 'rule_based' } }, 'Rules'],
    [{ origin: 'external', sourceType: 'EXTERNAL_UNMANAGED' }, 'Sync'],
    [{ botId: 'list-agent', sourceType: 'BUY_LIST' }, 'Lists']
  ])('preserves source identity for %j', (source, label) => {
    const row = normalizeExecution({ ...source, id: 'execution', sourceId: 'source-record', portfolioId: 'paper-account' })
    expect(executionSourceLabel(source)).toBe(label)
    expect(row).toMatchObject({ sourceLabel: label, sourceId: 'source-record', portfolioId: 'paper-account', origin: source.origin ?? null, botId: source.botId ?? null })
  })
})
