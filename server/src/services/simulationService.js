/**
 * Internal simulator (historical replay) — shared by the API and the worker.
 *
 * Enabled with BROKER_MODE=simulated and an owner-scoped SimulationAccount.
 * SIM_REPLAY_SESSION remains a compatibility default for unconfigured legacy users. Fills are labelled replays of that session's daily close from Alpha
 * Engine; they are never broker executions and never touch Alpaca. Live trading and
 * external order submission are unaffected (and stay disabled).
 */
import prisma from '../loaders/prisma.js'
import { AsyncLocalStorage } from 'node:async_hooks'

const simulationContext = new AsyncLocalStorage()
export const currentSimulation = () => simulationContext.getStore() ?? null
export const withSimulation = (config, fn) => simulationContext.run(config, fn)

export const SIM_ORDER_PREFIX = 'simreplay_'

export function simulationConfig(env = process.env) {
  if (env === process.env && currentSimulation()) return currentSimulation()
  const requested = env.BROKER_MODE === 'simulated'
  const session = String(env.SIM_REPLAY_SESSION ?? '').trim()
  const validSession = /^\d{4}-\d{2}-\d{2}$/.test(session) && !Number.isNaN(Date.parse(`${session}T00:00:00Z`)) && new Date(`${session}T00:00:00Z`).toISOString().slice(0, 10) === session
  const startingCash = Number(env.SIM_STARTING_CASH ?? 100_000)
  return {
    requested,
    enabled: requested && validSession && Number.isFinite(startingCash) && startingCash > 0,
    mode: 'historical_replay',
    session: validSession ? session : null,
    startingCash: Number.isFinite(startingCash) && startingCash > 0 ? startingCash : null,
    // Research decisions are judged at the replayed session's close, not the wall clock.
    clock: validSession ? new Date(`${session}T21:00:00Z`) : null,
  }
}

export function isSimulatedOrderId(id) {
  return typeof id === 'string' && id.startsWith(SIM_ORDER_PREFIX)
}

/** Simulated paper account from the user's simulator fills only (never broker data). */
export async function simulatedAccount(userId, { prismaClient = prisma, config } = {}) {
  config ??= await simulationConfigForUser(userId, { prismaClient })
  const fills = await prismaClient.execution.findMany({
    where: { userId, filledQuantity: { gt: 0 } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
  })
  let cash = config.startingCash ?? 0
  const positions = new Map()
  for (const e of fills) {
    if (!isSimulatedOrderId(e.brokerOrderId)) continue
    const qty = Number(e.filledQuantity) || 0
    const px = Number(e.filledPrice) || 0
    const fees = (Number(e.fees) || 0) + (Number(e.commission) || 0)
    const signed = String(e.direction).toLowerCase() === 'sell' ? -qty : qty
    cash -= signed * px + fees
    const p = positions.get(e.ticker) ?? { qty: 0, cost: 0 }
    p.qty += signed
    p.cost += signed * px
    positions.set(e.ticker, p)
  }
  const open = [...positions.entries()].filter(([, p]) => Math.abs(p.qty) > 1e-9)
  const marketValue = open.reduce((s, [, p]) => s + p.cost, 0) // valued at fill cost in replay
  return {
    simulated: true,
    mode: config.mode,
    session: config.session,
    cash: Number(cash.toFixed(2)),
    buying_power: Number(Math.max(0, cash).toFixed(2)),
    equity: Number((cash + marketValue).toFixed(2)),
    positions: open.map(([symbol, p]) => ({ symbol, qty: String(p.qty), avg_entry_price: p.qty ? Number((p.cost / p.qty).toFixed(4)) : 0 }))
  }
}

/** Persisted accounts take precedence over legacy environment defaults. */
export async function simulationConfigForUser(userId, { prismaClient = prisma } = {}) {
  const fallback = simulationConfig({ ...process.env })
  const account = await prismaClient.simulationAccount.findUnique({ where: { userId } })
  if (!account) return { ...fallback, userId }
  if (!fallback.requested) return { ...fallback, userId, accountId: userId, persisted: true, requested: true, enabled: false }
  const config = simulationConfig({ BROKER_MODE: 'simulated', SIM_REPLAY_SESSION: account.session, SIM_STARTING_CASH: account.startingCash })
  return { ...config, userId, accountId: userId, clock: new Date(account.replayClock), riskLimits: account.riskLimits ?? {}, persisted: true }
}

/** Configuration is create-once: changing it would reinterpret existing orders and cash. */
export async function createSimulationAccount(userId, { session, startingCash, riskLimits = {} }, { prismaClient = prisma } = {}) {
  if (process.env.BROKER_MODE !== 'simulated') throw Object.assign(new Error('Simulation is disabled'), { statusCode: 409 })
  const config = simulationConfig({ BROKER_MODE: 'simulated', SIM_REPLAY_SESSION: session, SIM_STARTING_CASH: startingCash })
  if (!config.enabled || startingCash > 9999999999.99 || Math.abs(Math.round(startingCash * 100) - startingCash * 100) > 1e-4) {
    throw Object.assign(new Error('Provide a valid session and positive starting cash with at most two decimals'), { statusCode: 400 })
  }
  const limits = {}
  for (const key of Object.keys(riskLimits).sort()) {
    if (!['maxOrderNotional', 'maxSessionNotional'].includes(key) || !Number.isFinite(riskLimits[key]) || riskLimits[key] <= 0) {
      throw Object.assign(new Error('Invalid simulation risk limits'), { statusCode: 400 })
    }
    limits[key] = riskLimits[key]
  }
  return prismaClient.$transaction(async (tx) => {
    // Serialize creation against other account requests for this owner.
    const locked = await tx.user.updateMany({ where: { id: userId }, data: { id: userId } })
    if (locked.count !== 1) throw Object.assign(new Error('Unknown user'), { statusCode: 404 })
    const existing = await tx.simulationAccount.findUnique({ where: { userId } })
    if (existing) {
      if (existing.session !== session || Number(existing.startingCash) !== startingCash || JSON.stringify(existing.riskLimits ?? {}) !== JSON.stringify(limits)) {
        throw Object.assign(new Error('Simulation configuration is fixed once created'), { statusCode: 409 })
      }
      return existing
    }
    // A legacy user must retain their old basis; explicit migration is separate.
    if (await tx.execution.findFirst({ where: { userId } }) || await tx.bot.findFirst({ where: { userId } })) {
      throw Object.assign(new Error('Existing bots or execution history require migration before configuring a simulation account'), { statusCode: 409 })
    }
    return tx.simulationAccount.create({ data: { userId, session, startingCash, replayClock: config.clock, riskLimits: limits } })
  }, { isolationLevel: 'ReadCommitted' })
}
