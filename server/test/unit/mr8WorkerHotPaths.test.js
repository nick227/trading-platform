import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'

const h = vi.hoisted(() => ({ db: null }))
vi.mock('../../../worker/src/db/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))

const { claimNextExecution } = await import('../../../worker/src/queues/orderWorker.js')

beforeEach(() => {
  h.db = createMemoryPrisma()
})

describe('MR 8 — worker hot-path and queue starvation fixes', () => {
  it('claimNextExecution paginates past >50 simulated AI executions without starving real broker orders', async () => {
    const baseTime = Date.now()
    for (let i = 0; i < 60; i++) {
      await h.db.execution.create({
        data: {
          id: `exec_ai_${i}`,
          userId: 'u1',
          portfolioId: 'p1',
          ticker: 'AAPL',
          side: 'buy',
          quantity: 1,
          status: 'queued',
          simulationContractVersion: null,
          sourceType: 'TEMPLATE',
          sourceId: 'tmpl_ai_catalyst_momentum',
          createdAt: new Date(baseTime + i)
        }
      })
    }
    await h.db.execution.create({
      data: {
        id: 'real_exec_1',
        userId: 'u1',
        portfolioId: 'p1',
        ticker: 'MSFT',
        side: 'buy',
        quantity: 2,
        status: 'queued',
        simulationContractVersion: null,
        sourceType: 'MANUAL',
        sourceId: 'manual',
        createdAt: new Date(baseTime + 100)
      }
    })

    const claimed = await claimNextExecution()
    expect(claimed?.id).toBe('real_exec_1')
    expect(claimed?.status).toBe('processing')
  })
})
