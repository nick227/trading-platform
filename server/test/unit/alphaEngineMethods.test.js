import { describe, expect, it, vi } from 'vitest'
import fastify from 'fastify'

const { default: routes, cache } = await import('../../src/routes/alphaEnginePublic.js')

const INVENTORY = {
  contract: 'alpha-engine-outputs/v1',
  outputs: [
    { output_id: 'price_range', family: 'calculation', class: 'session_calculation', status: 'production', title: 'Price range', method: 'price_range/v2',
      produces: 'Ranges.', schedule: 'lifecycle:ranges', consumers: [{ use: 'display' }, { use: 'research' }, { use: 'research' }] },
    { output_id: 'price_range_etf_shadow', family: 'calculation', class: 'session_calculation', status: 'shadow', title: 'Price range, ETF variant', method: 'x/v1', consumers: [] },
    { output_id: 'range_forward_coverage', family: 'calculation', class: 'forward_evaluation', status: 'production', title: 'Range forward coverage', evidence_kind: 'forward', consumers: [] },
    { output_id: 'session_close', family: 'calculation', class: 'session_calculation', status: 'production', title: 'Session close', consumers: [{ use: 'application' }] },
    { output_id: 'features', family: 'calculation', class: 'session_calculation', status: 'internal', title: 'Feature snapshot' },
    { output_id: 'base_rate_table', family: 'calculation', class: 'reference_dataset', status: 'production', title: 'Historical base rates' },
    { output_id: 'rankings', family: 'calculation', class: 'session_calculation', status: 'legacy', title: 'Rankings' },
  ],
}

function build(engine) {
  const app = fastify()
  app.register(routes, { engine, prisma: {}, cache: cache(), sessionCache: cache(), valuePortfolio: async () => ({}) })
  return app
}

describe('GET /methods (Validation)', () => {
  it('lists production, shadow and experimental calculations and forward evaluations, with declared uses', async () => {
    const engine = { getOutputs: vi.fn(async () => INVENTORY) }
    const res = await build(engine).inject({ method: 'GET', url: '/methods' })
    expect(res.statusCode).toBe(200)
    const { methods } = res.json().data
    expect(engine.getOutputs).toHaveBeenCalledWith({ family: 'calculation' })
    expect(methods.map((m) => m.id)).toEqual(['price_range', 'price_range_etf_shadow', 'range_forward_coverage'])
    expect(methods[0]).toMatchObject({ status: 'production', method: 'price_range/v2', usedFor: ['display', 'research'] })
    expect(methods[1].usedFor).toEqual([])
    expect(methods[2]).toMatchObject({ class: 'forward_evaluation', evidenceKind: 'forward', method: null })
  })

  it('answers 503 when Alpha Engine is unreachable, never an empty list', async () => {
    const engine = { getOutputs: vi.fn(async () => { throw Object.assign(new Error('down'), { code: 'ECONNREFUSED' }) }) }
    const res = await build(engine).inject({ method: 'GET', url: '/methods' })
    expect(res.statusCode).toBe(503)
    expect(res.json().error).toBe('alpha_engine_unavailable')
  })
})
