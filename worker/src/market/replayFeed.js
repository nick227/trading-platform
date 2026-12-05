/**
 * Historical-replay price feed (simulator mode only). Replaces the Alpaca stream:
 * every tick interval, for each enabled bot's tickers, publishes the configured replay
 * session's daily close into the price cache and evaluates bots. The calendar is marked
 * open because the replayed session was a trading session — this is a labelled replay,
 * not live market hours.
 */
import prisma from '../db/prisma.js'
import { simulationConfigForUser, withSimulation } from '../../../server/src/services/simulationService.js'
import { log } from '../logger.js'
import { priceCache } from './priceCache.js'
import { setMarketOpenState } from './calendar.js'
import { engineClient } from '../../../server/src/clients/engine.js'

export const replayFeedConfig = { tickMs: Number(process.env.REPLAY_TICK_MS ?? 30_000) }
let timer = null

export async function replayTick({ session, userId, onTick, prismaClient = prisma, sessionClose = (t, s) => engineClient.getSessionClose(t, s) }) {
  const bots = await prismaClient.bot.findMany({ where: { enabled: true, deletedAt: null, ...(userId ? { userId } : {}) }, select: { config: true } })
  const tickers = [...new Set(bots.flatMap((b) => (Array.isArray(b.config?.tickers) ? b.config.tickers : [])).map((t) => String(t).toUpperCase()))]
  const out = []
  for (const ticker of tickers) {
    try {
      const px = await sessionClose(ticker, session)
      if (!px || px.session !== session || !(Number(px.close) > 0)) {
        log.warn({ ticker, session, got: px?.session ?? null }, 'replay_price_unavailable')
        continue
      }
      priceCache.set(ticker, { last: Number(px.close), bid: Number(px.close), ask: Number(px.close) })
      await onTick(ticker)
      out.push(ticker)
    } catch (err) {
      log.warn({ ticker, session, err: err.message }, 'replay_tick_error')
    }
  }
  return out
}

/** Resolve each owner's persisted session independently on every cycle. */
export async function replayAccountsTick({ onTick, prismaClient = prisma, sessionClose } = {}) {
  const bots = await prismaClient.bot.findMany({ where: { enabled: true, deletedAt: null }, select: { userId: true } })
  const results = []
  for (const userId of new Set(bots.map((b) => b.userId))) {
    try {
      const config = await simulationConfigForUser(userId, { prismaClient })
      if (!config.enabled) continue
      results.push(await withSimulation(config, () => replayTick({ session: config.session, userId, onTick,
        prismaClient, ...(sessionClose ? { sessionClose } : {}) })))
    } catch (err) {
      log.warn({ userId, err: err.message }, 'replay_account_error')
    }
  }
  return results
}

export function startReplayFeed({ onTick }) {
  setMarketOpenState(true)
  let active = false
  const run = async () => {
    if (active) return
    active = true
    try { await replayAccountsTick({ onTick }) }
    catch (err) { log.error({ err: err.message }, 'replay_feed_error') }
    finally { active = false }
  }
  run()
  timer = setInterval(run, replayFeedConfig.tickMs)
  log.info({ tickMs: replayFeedConfig.tickMs }, 'replay_feed_started')
}

export function stopReplayFeed() {
  if (timer) clearInterval(timer)
  timer = null
}
