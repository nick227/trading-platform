import { describe, it, expect, vi } from 'vitest'

const order = []
vi.mock('../../src/services/researchWorkflows/runner.js', () => ({
  researchModel: () => 'gpt-4o-mini',
  runResearchSession: vi.fn(async ({ handle }) => { order.push(handle); return { status: 'completed' } })
}))
const { runResearchWorkflows } = await import('../../src/jobs/researchWorkflowJob.js')

describe('runResearchWorkflows', () => {
  it('is off unless enabled', async () => {
    expect((await runResearchWorkflows({ env: {} })).status).toBe('disabled')
  })
  it('runs original-source analysts via productionPipeline and pauses redundant legacy loops', async () => {
    const out = await runResearchWorkflows({
      env: { ENABLE_RESEARCH_WORKFLOWS: 'true', AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS: '500' },
      session: '2026-12-04', provider: {}, governorFor: () => ({}), log: { log() {}, warn() {} }
    })
    expect(out.runs).toHaveLength(8)
    expect(order).not.toContain('eleanor')
    expect(order).not.toContain('maya')
    expect(order).not.toContain('adrian')
    expect(order).not.toContain('victor')
    expect(order).not.toContain('claire')
    expect(order).not.toContain('evelyn')
    expect(order).not.toContain('marcus')
    expect(order).not.toContain('julian')
    expect(out.runs.find(r => r.handle === 'claire')?.status).toBe('paused_discipline_redesign')
    expect(out.runs.find(r => r.handle === 'evelyn')?.status).toBe('paused_discipline_redesign')
    expect(out.runs.find(r => r.handle === 'marcus')?.status).toBe('paused_discipline_redesign')
    expect(out.runs.find(r => r.handle === 'julian')?.status).toBe('paused_discipline_redesign')
  })
})
