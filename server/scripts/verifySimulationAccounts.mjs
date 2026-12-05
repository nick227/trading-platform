/** Run against a disposable, migrated *_test database with SIMULATION_TEST_DATABASE_URL.
 * Four OS processes submit the same 50 bot orders for 10 independent replay accounts.
 */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const url = process.env.SIMULATION_TEST_DATABASE_URL
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Provide SIMULATION_TEST_DATABASE_URL for a disposable *_test database')
process.env.DATABASE_URL = url
process.env.BROKER_MODE = 'simulated'
process.env.SIM_REPLAY_SESSION = ''
const { PrismaClient } = await import('@prisma/client')
const { createSimulationAccount, simulationConfigForUser } = await import('../src/services/simulationService.js')
const { SimulatedBroker } = await import('../../worker/src/broker/simulatedBroker.js')
const { BrokerRejectionError } = await import('../../worker/src/broker/alpacaClient.js')
const db = new PrismaClient({ datasources: { db: { url } } })
const priceFor = (session) => session === '2026-11-19' ? 100 : 200
const brokerFor = async (userId) => new SimulatedBroker(userId, {
  config: await simulationConfigForUser(userId, { prismaClient: db }), prismaClient: db,
  sessionClose: async (ticker, session) => ({ ticker, session, close: priceFor(session) })
})
if (process.argv[2] === 'child') {
  try {
    process.send('ready')
    const orders = await new Promise((resolve) => process.once('message', resolve))
    for (const order of orders) {
      const broker = await brokerFor(order.userId)
      try { await broker.submitOrder({ ticker: 'SPY', side: 'buy', qty: 1, clientOrderId: order.clientOrderId }) }
      catch (err) { if (!(err instanceof BrokerRejectionError) || !String(err.reason).includes('client_order_id')) throw err }
    }
  } finally { await db.$disconnect(); process.disconnect() }
} else {
  const prefix = `simtest_${randomUUID().slice(0, 8)}`
  const users = [], orders = [], children = []
  try {
    for (let i = 0; i < 10; i++) {
      const userId = `${prefix}_u${i}`, portfolioId = `${prefix}_p${i}`
      const session = i % 2 ? '2026-11-20' : '2026-11-19', startingCash = 2000 + i * 100
      await db.user.create({ data: { id: userId, email: `${userId}@example.test`, passwordHash: 'test-only', fullName: 'Test' } })
      await db.portfolio.create({ data: { id: portfolioId, userId, name: 'Test' } })
      await createSimulationAccount(userId, { session, startingCash, riskLimits: { maxSessionNotional: 5000 } }, { prismaClient: db })
      users.push({ userId, session, startingCash })
      for (let j = 0; j < 5; j++) {
        const id = `${prefix}_e${i}_${j}`, botId = `${prefix}_b${i}_${j}`
        await db.bot.create({ data: { id: botId, userId, portfolioId, name: 'Test', config: {} } })
        orders.push(await db.execution.create({ data: { id, userId, portfolioId, botId, ticker: 'SPY', direction: 'buy', quantity: 1,
          price: priceFor(session), status: 'processing', clientOrderId: `tp_${id}`, pnl: 0, fees: 0, commission: 0 } }))
      }
    }
    const ready = [], done = []
    for (let i = 0; i < 4; i++) {
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'child'], { env: process.env, timeout: 60_000, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] })
      children.push(child)
      ready.push(new Promise((resolve, reject) => { child.once('message', resolve); child.once('error', reject); child.once('exit', () => reject(new Error('worker exited before ready'))) }))
      done.push(new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`worker exited ${code}`))) }))
    }
    await Promise.all([Promise.all(ready).then(() => children.forEach((c) => c.send(orders))), Promise.all(done)])
    const fills = await db.execution.findMany({ where: { id: { startsWith: prefix }, brokerStatus: 'filled' } })
    assert.equal(fills.length, 50)
    // New broker objects reconstruct all state from the database after submitters exit.
    for (const user of users) {
      const broker = await brokerFor(user.userId)
      const account = await broker.getAccount()
      assert.equal(account.cash, user.startingCash - 5 * priceFor(user.session))
      assert.equal(account.positions[0].qty, '5')
      for (const e of fills.filter((e) => e.userId === user.userId)) {
        assert.equal(Number(e.filledPrice), priceFor(user.session))
        assert.equal((await broker.getOrderByClientOrderId(e.clientOrderId)).filledQty, 1)
      }
    }
    // Competing new orders cannot spend the same remaining cash.
    const u = users[0], broker = await brokerFor(u.userId)
    const remaining = (await broker.getAccount()).cash
    const qty = Math.floor(remaining / 100)
    const extra = []
    for (let i = 0; i < 2; i++) {
      const sample = orders[0], id = `${prefix}_overspend_${i}`
      await db.execution.create({ data: { id, userId: u.userId, portfolioId: sample.portfolioId, botId: sample.botId, ticker: 'SPY', direction: 'buy', quantity: qty,
        price: 100, status: 'processing', clientOrderId: `tp_${id}`, pnl: 0, fees: 0, commission: 0 } })
      extra.push((await brokerFor(u.userId)).submitOrder({ ticker: 'SPY', side: 'buy', qty, clientOrderId: `tp_${id}` }))
    }
    const results = await Promise.allSettled(extra)
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
    assert.equal((await broker.getAccount()).cash, 0)
    console.log('PASS: 10 accounts, 50 bots, 2 replay sessions, 4 processes, 200 submissions → 50 durable fills; restart and atomic balance checks passed')
  } finally {
    for (const c of children) if (c.exitCode === null) c.kill()
    await db.execution.deleteMany({ where: { id: { startsWith: prefix } } })
    await db.bot.deleteMany({ where: { id: { startsWith: prefix } } })
    await db.portfolio.deleteMany({ where: { id: { startsWith: prefix } } })
    await db.user.deleteMany({ where: { id: { startsWith: prefix } } })
    await db.$disconnect()
  }
}
