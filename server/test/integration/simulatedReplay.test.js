/** Historical replay cannot use operational bot/order writes. Legacy reads remain intact. */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { InternalSimulatorProvider } from '../../src/execution/providers/InternalSimulatorProvider.js'
import { simulatedAccount, simulationConfig } from '../../src/services/simulationService.js'
import { evaluateBot } from '../../../worker/src/engine/botEngine.js'

afterEach(() => vi.unstubAllEnvs())
const config = { enabled: true, mode: 'historical_replay', session: '2026-11-20', startingCash: 1000, executionModel: 'daily_close' }
describe('historical operational containment', () => {
  it('refuses global historical bot evaluation before touching operational state', async () => {
    vi.stubEnv('BROKER_MODE', 'simulated'); vi.stubEnv('SIM_REPLAY_SESSION', config.session)
    expect(simulationConfig().mode).toBe('historical_replay')
    await expect(evaluateBot({ id: 'operational-bot' }, 'SPY')).rejects.toMatchObject({ code: 'RESEARCH_ISOLATION_REQUIRED' })
  })
  it('cannot submit a persisted legacy order through a replay-configured provider', async () => {
    const db = createMemoryPrisma()
    const row = await db.execution.create({ data: { id: 'legacy_pending', userId: 'u', clientOrderId: 'cid', status: 'queued' } })
    const provider = new InternalSimulatorProvider('u', { config, prismaClient: db })
    await expect(provider.submitOrder({ ticker: 'SPY', side: 'buy', qty: 1, clientOrderId: 'cid' })).rejects.toMatchObject({ code: 'SIMULATION_LIFECYCLE_REQUIRED' })
    expect(await db.execution.findUnique({ where: { id: row.id } })).toEqual(row)
  })
  it('preserves original historical fills and account semantics on reads', async () => {
    const db = createMemoryPrisma()
    const row = await db.execution.create({ data: { id: 'legacy_fill', userId: 'u', ticker: 'SPY', direction: 'buy', quantity: 2,
      price: 100, filledQuantity: 2, filledPrice: 100, fees: 0, commission: 0, status: 'filled', clientOrderId: 'cid',
      brokerOrderId: 'simreplay_2026-11-20_cid', filledAt: new Date('2026-11-20T21:00:00Z') } })
    const account = await simulatedAccount('u', { prismaClient: db, config })
    expect(account).toMatchObject({ cash: 800, positions: [{ symbol: 'SPY', qty: '2' }] })
    expect(await db.execution.findUnique({ where: { id: row.id } })).toEqual(row)
  })
})
