import { readFile } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { buildSimulationInstructions, readSimulationInstructions } from '../../src/execution/simulation/contract.js'

// Explicit opt-in only. This suite owns a disposable local database, never DATABASE_URL.
const url = process.env.SIMULATION_MIGRATION_DATABASE_URL
if (url) {
  const parsed = new URL(url)
  if (!['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname) ||
      !parsed.pathname.endsWith('_simulation_migration_test')) {
    throw new Error('Migration test requires a local disposable *_simulation_migration_test database')
  }
}

describe.skipIf(!url)('MR1 migration and Prisma round-trip (real database)', () => {
  let db
  let baseline
  let owned = false

  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url } } })
    const tables = await db.$queryRaw`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()`
    if (tables.length) throw new Error('Migration test database must be empty; refusing to touch existing tables')
    const sql = await readFile(new URL('../fixtures/simulation/legacy-execution.sql', import.meta.url), 'utf8')
    await db.$executeRawUnsafe(sql)
    owned = true
    // Old application inserts: no awareness of any new column or model.
    for (const [id, status, simSession, sourceId] of [
      ['legacy-filled', 'filled', '2026-11-27', 'paper-now'],
      ['legacy-waiting', 'queued', '2026-11-27', 'paper-wait:target'],
      ['broker-filled', 'filled', null, null]
    ]) {
      await db.$executeRaw`INSERT INTO Execution
        (id, userId, portfolioId, ticker, direction, quantity, price, status, simSession,
         sourceId, commission, fees, filledPrice, filledAt, createdAt)
        VALUES (${id}, 'user', 'portfolio', 'SPY', 'buy', 1.25, 123.456789, ${status},
          ${simSession}, ${sourceId}, 1.95, 0.25, 123.456789,
          '2026-11-28 02:15:16.123', '2026-11-28 02:15:15.123')`
    }
    baseline = await db.$queryRaw`SELECT * FROM Execution ORDER BY id`
    const migration = await readFile(new URL('../../prisma/migrations/20261202040000_simulation_execution_contract/migration.sql', import.meta.url), 'utf8')
    for (const statement of migration.split(';').map(s => s.trim()).filter(Boolean)) {
      await db.$executeRawUnsafe(statement)
    }
    const operational = await readFile(new URL('../../prisma/migrations/20261203050000_simulation_observations/migration.sql', import.meta.url), 'utf8')
    for (const statement of operational.split(';').map(s => s.trim()).filter(Boolean)) {
      await db.$executeRawUnsafe(statement)
    }
  })

  afterAll(async () => {
    if (owned) {
      await db.$executeRawUnsafe('DROP TABLE IF EXISTS `SimulationObservation`')
      await db.$executeRawUnsafe('DROP TABLE IF EXISTS `SimulationSymbol`')
      await db.$executeRawUnsafe('DROP TABLE `Execution`')
    }
    await db?.$disconnect()
  })

  it('preserves every preexisting column exactly and leaves new semantics unknown', async () => {
    const migrated = await db.$queryRaw`SELECT * FROM Execution ORDER BY id`
    expect(migrated).toHaveLength(baseline.length)
    for (let i = 0; i < baseline.length; i++) {
      const oldKeys = Object.keys(baseline[i])
      expect(Object.fromEntries(oldKeys.map(key => [key, migrated[i][key]]))).toEqual(baseline[i])
      const added = Object.keys(migrated[i]).filter(key => !oldKeys.includes(key))
      expect(added.length).toBeGreaterThan(0)
      for (const key of added) expect(migrated[i][key]).toBeNull()
      expect(readSimulationInstructions(migrated[i])).toBeNull()
    }
  })

  it('keeps inserts from the old application unversioned after migration', async () => {
    await db.$executeRaw`INSERT INTO Execution
      (id, userId, portfolioId, ticker, direction, quantity, price, commission, fees)
      VALUES ('old-app-after-migration', 'user', 'portfolio', 'SPY', 'sell', 1, 100, 0, 0)`
    const saved = await db.execution.findUnique({ where: { id: 'old-app-after-migration' } })
    expect(saved.status).toBe('queued')
    expect(saved.simulationContractVersion).toBeNull()
    expect(readSimulationInstructions(saved)).toBeNull()
  })

  it('round-trips new instructions, decimal prices and distinct observation times through Prisma', async () => {
    const instructions = buildSimulationInstructions({
      clockMode: 'exchange', orderType: 'limit', limitPrice: '99999999999999.123456', timeInForce: 'day',
      decisionAt: '2026-12-01T22:00:00.123Z', acceptedAt: '2026-12-01T22:00:01.456Z',
      eligibleAt: '2026-12-02T14:30:00Z', eligibleSession: '2026-12-02', expiresAt: '2026-12-02T21:00:00Z'
    })
    const snapshot = { source: 'fixture', adjustmentBasis: 'split_dividend_adjusted', session: '2026-12-02', price: '100.123456' }
    await db.execution.create({ data: {
      id: 'v1', userId: 'user', portfolioId: 'portfolio', ticker: 'SPY', direction: 'buy',
      quantity: 1, price: 100, commission: 0, fees: 0, ...instructions,
      simulationEventAt: new Date('2026-12-02T14:30:00Z'),
      simulationObservedAt: new Date('2026-12-02T21:00:00Z'),
      simulationAvailableAt: new Date('2026-12-02T22:01:02.345Z'),
      simulationProcessedAt: new Date('2026-12-02T22:05:06.789Z'),
      simulationObservationId: 'fixture:2026-12-02:v1', simulationObservation: snapshot
    } })
    const saved = await db.execution.findUnique({ where: { id: 'v1' } })
    expect(readSimulationInstructions(saved)).toEqual(instructions)
    expect(saved.simulationObservation).toEqual(snapshot)
    expect(saved.simulationObservationId).toBe('fixture:2026-12-02:v1')
    expect(saved.simulationEventAt.toISOString()).toBe('2026-12-02T14:30:00.000Z')
    expect(saved.simulationObservedAt.toISOString()).toBe('2026-12-02T21:00:00.000Z')
    expect(saved.simulationAvailableAt.toISOString()).toBe('2026-12-02T22:01:02.345Z')
    expect(saved.simulationProcessedAt.toISOString()).toBe('2026-12-02T22:05:06.789Z')
  })
})
