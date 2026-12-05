/** Real InnoDB admission regression. Requires a disposable schema populated by prisma db push.
 * ADMISSION_TEST_DATABASE_URL=mysql://.../tradeloom_admission_test node scripts/verifyBotAdmission.mjs
 * Four separate processes race 50 bots owned by 10 users, with no active-intent keys.
 */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const url = process.env.ADMISSION_TEST_DATABASE_URL
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Provide ADMISSION_TEST_DATABASE_URL pointing to a disposable *_test database')
process.env.DATABASE_URL = url
const { PrismaClient } = await import('@prisma/client')
const { withBotAdmission } = await import('../../worker/src/engine/botAdmission.js')
const db = new PrismaClient({ datasources: { db: { url } } })
const cooldownRule = { config: { windowMs: 3_600_000 } }
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function place(bot, fail = false) {
  return withBotAdmission(db, { bot, ticker: 'SPY', cooldownRule }, async (tx) => {
    await pause(20) // keep the row locked while competitors attempt admission
    const row = await tx.execution.create({ data: {
      id: `admit_${randomUUID()}`, userId: bot.userId, portfolioId: bot.portfolioId, botId: bot.id,
      ticker: 'SPY', direction: 'buy', quantity: 1, price: 100, status: 'filled',
      filledAt: new Date(), filledQuantity: 1, filledPrice: 100, origin: 'bot', pnl: 0, commission: 0, fees: 0
    } })
    if (fail) throw new Error('injected_rollback')
    return row
  })
}

if (process.argv[2] === 'child') {
  try {
    process.send('ready')
    const bots = await new Promise((resolve) => process.once('message', resolve))
    for (const bot of bots) {
      try { await place(bot) } catch (err) { if (!err.cooldownBlock) throw err }
    }
  } finally { await db.$disconnect(); process.disconnect() }
} else {
  const prefix = `admission_${randomUUID().slice(0, 8)}`
  const bots = []
  const children = []
  try {
    for (let user = 0; user < 10; user++) {
      const userId = `${prefix}_u${user}`
      const portfolioId = `${prefix}_p${user}`
      await db.portfolio.create({ data: { id: portfolioId, userId, name: 'Admission test' } })
      for (let b = 0; b < 5; b++) bots.push(await db.bot.create({ data: {
        id: `${prefix}_b${user}_${b}`, userId, portfolioId, name: 'Admission test', config: {}
      } }))
    }
    const completions = []
    const ready = []
    for (let n = 0; n < 4; n++) {
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'child'], { env: process.env, timeout: 60_000, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] })
      children.push(child)
      completions.push(new Promise((resolve, reject) => {
        child.once('error', reject)
        child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`worker exited ${code}`)))
      }))
      ready.push(new Promise((resolve, reject) => {
        child.once('message', resolve)
        child.once('error', reject)
        child.once('exit', () => reject(new Error('worker exited before ready')))
      }))
    }
    await Promise.all([
      Promise.all(ready).then(() => children.forEach((child) => child.send(bots))),
      Promise.all(completions)
    ])
    const executions = await db.execution.findMany({ where: { botId: { in: bots.map((b) => b.id) } } })
    assert.equal(executions.length, 50)
    for (const bot of bots) {
      const own = executions.filter((e) => e.botId === bot.id)
      assert.equal(own.length, 1)
      assert.equal(own[0].userId, bot.userId)
      assert.equal(own[0].portfolioId, bot.portfolioId)
    }
    await assert.rejects(place({ ...bots[0], userId: bots[5].userId }), /bot_context_changed/)
    await db.bot.update({ where: { id: bots[0].id }, data: { enabled: false } })
    await assert.rejects(place(bots[0]), /bot_context_changed/)
    await db.portfolio.update({ where: { id: bots[5].portfolioId }, data: { userId: bots[0].userId } })
    await assert.rejects(place(bots[5]), /portfolio_owner_mismatch/)
    // Remove only this test bot's fill, then prove rollback releases its lock and leaves no intent.
    await db.execution.deleteMany({ where: { botId: bots[10].id } })
    await assert.rejects(place(bots[10], true), /injected_rollback/)
    assert.equal(await db.execution.count({ where: { botId: bots[10].id } }), 0)
    await place(bots[10])
    console.log('PASS: 10 owners, 50 bots, 4 processes, 200 attempts → 50 fills; ownership, pause and rollback verified')
  } finally {
    for (const child of children) if (child.exitCode === null) child.kill()
    await db.execution.deleteMany({ where: { botId: { startsWith: prefix } } })
    await db.bot.deleteMany({ where: { id: { startsWith: prefix } } })
    await db.portfolio.deleteMany({ where: { id: { startsWith: prefix } } })
    await db.$disconnect()
  }
}
