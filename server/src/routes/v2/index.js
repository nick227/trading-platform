// v2 Daily Trading Calendar API. Mounted at /api/v2 behind authenticate.
import prisma from '../../loaders/prisma.js'
import { loadDay, loadMonth, loadAgenda, parseSession, todaySession } from '../../v2/dayView.js'
import { loadPortfolio, loadTradeHistory, loadTradeDetail } from '../../v2/portfolioView.js'
import { planFromIdea, editBlock, setState, createCustom, scheduleBlock, cancelBlock, EventError } from '../../v2/events.js'
import { setPractice, practiceEnabled } from '../../v2/practice.js'
import { createReminder, createPriceAlert, cancelItem, updateItem } from '../../v2/personalItems.js'
import { upcomingMacro } from '../../v2/macro.js'
import { defaultSymbolDeps } from '../../v2/symbolHistory.js'
import { adHocSymbol, capabilitiesFor, knownSymbol, markViewed, normalize, searchSymbols } from '../../v2/symbols.js'
import { loadWatchlist } from '../../v2/settings.js'
import { loadSettings, updateRisk, updatePreferences, updateWatchlist } from '../../v2/settings.js'
import { listAlerts } from '../../v2/alertFeed.js'
import { listChannels, savePushSubscription, removePushSubscription, createWebhook, updateWebhook, deleteWebhook, saveAlertPreferences } from '../../v2/alertChannels.js'
import { sendTestPing } from '../../v2/alertDispatcher.js'
import webPush from 'web-push'
import { recordFill, undoLastFill, checkIn, moveStop } from '../../v2/fills.js'
import { refreshUserConnections, syncableConnections, reassignBrokerFill, markMentalStop } from '../../v2/brokers/sync.js'
import { runShadowIntent, executionStatus, setExecutionOptIn, pauseExecution, resumeExecution, armAuto } from '../../v2/execution/shadow.js'
import { executionMode } from '../../v2/execution/ExecutionAdapter.js'
import { runPaperOneClick, cancelPaperOrder, reconcilePaperOrder } from '../../v2/execution/paper.js'
import { loadChart, loadBackdrop, alpacaBarsFetcher } from '../../v2/chart.js'
import { deskBriefFromDay } from '../../v2/brief.js'
import { listArchived, restoreDraft } from '../../v2/drafts.js'
import { loadWeeklyReview } from '../../v2/weeklyReview.js'
import { morningView, saveMorning, eveningView, saveEvening } from '../../v2/rituals.js'
import { aeContextFor, newsFor, NewsError, universeEarnings } from '../../v2/marketContext.js'
import { deskGovernor } from '../../v2/ai/governor.js'
import { runDeskTurn, thread, liveDeps, decideProposal } from '../../v2/ai/service.js'
import { loadFeed, askCanned, dismissMessage } from '../../v2/deskFeed.js'
import { stripLiveIexFromChart, userMayUseSharedIex } from '../../v2/sharedIex.js'
import { errorResponse } from '../../v2/deskError.js'

const fetchBars = alpacaBarsFetcher()
const symbolDeps = defaultSymbolDeps() // L7: asset lookup, snapshots, rate-limited backfill

export default async function v2Routes(fastify) {
  // Desk errors (DeskError and its kinds) and plain 400s become { error: { code, message, ...details } }.
  const fail = (reply, err) => {
    const r = errorResponse(err)
    if (!r) throw err
    return reply.code(r.statusCode).send(r.body)
  }
  const userId = (request) => request.user.id
  const sharedIex = (request) => userMayUseSharedIex(request.user)

  fastify.get('/day', async (request, reply) => {
    try {
      const session = parseSession(request.query?.session)
      return { data: await loadDay(prisma, { userId: userId(request), session, sharedIex: sharedIex(request) }) }
    } catch (err) { return fail(reply, err) }
  })
  fastify.get('/month', async (request, reply) => {
    try {
      const month = request.query?.month || todaySession().slice(0, 7)
      return { data: await loadMonth(prisma, { userId: userId(request), month }) }
    } catch (err) { return fail(reply, err) }
  })

  // "+ Plan this trade" / "Skip this idea" from an idea: { predictionId, skip? }
  // or "+ New idea", the user's own block: { custom: true, symbol, title?, thesis?, state?, window?, levels? }
  fastify.post('/events', async (request, reply) => {
    try {
      const { predictionId, skip = null, custom = false } = request.body ?? {}
      if (custom) {
        // A ticker that isn't saved anywhere is an ad-hoc lookup: validated, daily context only (L7).
        if (request.body?.symbol) await adHocSymbol(prisma, { symbol: request.body.symbol, deps: symbolDeps })
        return { data: await createCustom(prisma, { userId: userId(request), body: request.body }) }
      }
      if (!predictionId) throw new EventError('predictionId is required', 'BAD_REQUEST')
      // Practice this, straight from a suggestion (MP2): schedule it, then hand it to the simulator.
      const { practice = false, ...overrides } = request.body ?? {}
      // Refuse before scheduling anything, so a refused Practice doesn't leave a half-made plan behind.
      if (practice && !skip && !practiceEnabled()) throw new EventError('Practice isn’t available yet', 'PRACTICE_OFF', 403)
      const planned = await planFromIdea(prisma, { userId: userId(request), predictionId, skip, overrides })
      if (practice && !skip) return { data: await setPractice(prisma, { userId: userId(request), eventId: planned.event.id, on: true }) }
      return { data: planned }
    } catch (err) { return fail(reply, err) }
  })
  // Edit levels / trigger / timing: a new version.
  fastify.post('/events/:id/versions', async (request, reply) => {
    try {
      return { data: await editBlock(prisma, { userId: userId(request), eventId: request.params.id, changes: request.body ?? {} }) }
    } catch (err) { return fail(reply, err) }
  })
  // Place an unscheduled block on the grid: { windowStartAt, windowEndAt, entryPrice?, stopPrice?, goalPrice? }
  fastify.post('/events/:id/schedule', async (request, reply) => {
    try { return { data: await scheduleBlock(prisma, { userId: userId(request), eventId: request.params.id, body: request.body ?? {} }) } } catch (err) { return fail(reply, err) }
  })
  // Multi-day trade agenda: upcoming scheduled trades and recent past executions.
  fastify.get('/events/agenda', async (request, reply) => {
    try { return { data: await loadAgenda(prisma, { userId: userId(request) }) } } catch (err) { return fail(reply, err) }
  })
  // Unified Portfolio & Trade History read APIs (MR 3).
  fastify.get('/portfolio', async (request, reply) => {
    try {
      const q = request.query ?? {}
      return {
        data: await loadPortfolio(prisma, {
          userId: userId(request),
          environment: q.environment ?? null,
          verification: q.verification ?? null,
        }),
      }
    } catch (err) { return fail(reply, err) }
  })
  fastify.get('/trades', async (request, reply) => {
    try {
      const q = request.query ?? {}
      return {
        data: await loadTradeHistory(prisma, {
          userId: userId(request),
          verification: q.verification ?? 'all',
          environment: q.environment ?? 'all',
          symbol: q.symbol ?? null,
          from: q.from ?? null,
          to: q.to ?? null,
          page: q.page ?? 1,
          pageSize: q.pageSize ?? 25,
        }),
      }
    } catch (err) { return fail(reply, err) }
  })
  fastify.get('/trades/:id', async (request, reply) => {
    try {
      return { data: await loadTradeDetail(prisma, { userId: userId(request), eventId: request.params.id }) }
    } catch (err) { return fail(reply, err) }
  })
  // L9 Archive drawer: stale drafts, newest first; Restore brings one back to today's tray.
  fastify.get('/events/archived', async (request, reply) => {
    try { return { data: await listArchived(prisma, { userId: userId(request) }) } } catch (err) { return fail(reply, err) }
  })
  fastify.post('/events/:id/restore', async (request, reply) => {
    try { return { data: await restoreDraft(prisma, { userId: userId(request), eventId: request.params.id }) } } catch (err) { return fail(reply, err) }
  })
  // L9 rituals: Pre-Market Check-In (morning) and Close-Out Ritual (evening). Optional, no penalties.
  fastify.get('/rituals/:session/morning', async (request, reply) => {
    try {
      const earnings = await universeEarnings({ now: new Date() }).catch(() => null)
      return { data: await morningView(prisma, { userId: userId(request), session: request.params.session, earnings }) }
    } catch (err) { return fail(reply, err) }
  })
  fastify.post('/rituals/:session/morning', async (request, reply) => {
    try { return { data: await saveMorning(prisma, { userId: userId(request), session: request.params.session, body: request.body ?? {} }) } } catch (err) { return fail(reply, err) }
  })
  fastify.get('/rituals/:session/evening', async (request, reply) => {
    try { return { data: await eveningView(prisma, { userId: userId(request), session: request.params.session }) } } catch (err) { return fail(reply, err) }
  })
  fastify.post('/rituals/:session/evening', async (request, reply) => {
    try { return { data: await saveEvening(prisma, { userId: userId(request), session: request.params.session, body: request.body ?? {} }) } } catch (err) { return fail(reply, err) }
  })
  // Delete from the tray (soft cancel; unscheduled blocks with no trades only).
  fastify.delete('/events/:id', async (request, reply) => {
    try { return { data: await cancelBlock(prisma, { userId: userId(request), eventId: request.params.id }) } } catch (err) { return fail(reply, err) }
  })
  // { state: 'watching' | 'planned' | 'unscheduled' | 'skipped', reason? }
  // Personal schedule items (no Alpha Engine, AI or broker needed): a reminder at a time, a price alert on a stock.
  fastify.post('/reminders', async (request, reply) => {
    try { return { data: await createReminder(prisma, { userId: userId(request), body: request.body ?? {} }) } } catch (err) { return fail(reply, err) }
  })
  fastify.post('/price-alerts', async (request, reply) => {
    try { return { data: await createPriceAlert(prisma, { userId: userId(request), body: request.body ?? {} }) } } catch (err) { return fail(reply, err) }
  })
  fastify.put('/items/:id', async (request, reply) => {
    try { return { data: await updateItem(prisma, { userId: userId(request), eventId: request.params.id, body: request.body ?? {} }) } } catch (err) { return fail(reply, err) }
  })
  fastify.delete('/items/:id', async (request, reply) => {
    try { return { data: await cancelItem(prisma, { userId: userId(request), eventId: request.params.id }) } } catch (err) { return fail(reply, err) }
  })
  // Practice this / Stop practicing (MP2): { on: boolean }. The simulator records simulated trades only.
  fastify.post('/events/:id/practice', async (request, reply) => {
    try {
      return { data: await setPractice(prisma, { userId: userId(request), eventId: request.params.id, on: request.body?.on !== false }) }
    } catch (err) { return fail(reply, err) }
  })
  fastify.post('/events/:id/state', async (request, reply) => {
    try {
      const { state, reason = null } = request.body ?? {}
      return { data: await setState(prisma, { userId: userId(request), eventId: request.params.id, state, reason }) }
    } catch (err) { return fail(reply, err) }
  })
  // "I got in at…" / "I got out at…": { side: 'buy' | 'sell', price, qty?, at? }
  fastify.post('/events/:id/fills', async (request, reply) => {
    try {
      const { side, price, qty = null, at = null } = request.body ?? {}
      return { data: await recordFill(prisma, { userId: userId(request), eventId: request.params.id, side, price, qty, at }) }
    } catch (err) { return fail(reply, err) }
  })
  fastify.post('/events/:id/fills/undo', async (request, reply) => {
    try { return { data: await undoLastFill(prisma, { userId: userId(request), eventId: request.params.id }) } } catch (err) { return fail(reply, err) }
  })
  // Move the get-out while holding: { stopPrice, confirmWiden? }. Widening needs confirmWiden (after the client's pause).
  fastify.post('/events/:id/stop', async (request, reply) => {
    try {
      const b = request.body ?? {}
      return { data: await moveStop(prisma, { userId: userId(request), eventId: request.params.id, stopPrice: b.stopPrice, confirmWiden: b.confirmWiden === true }) }
    } catch (err) { return fail(reply, err) }
  })
  // { answer: 'followed' | 'late' | 'moved_stop' | 'other', note?: one line, ≤ 140 characters }
  fastify.post('/events/:id/check-in', async (request, reply) => {
    try { return { data: await checkIn(prisma, { userId: userId(request), eventId: request.params.id, answer: request.body?.answer, note: request.body?.note ?? null }) } } catch (err) { return fail(reply, err) }
  })
  // Candles + levels for the Details chart: ?symbol=NVDA&session=YYYY-MM-DD
  // The desk brief: the same read the calendar renders, for anything that reads the day whole (Ask AI later).
  // Slice 1 broker sync (read-only). Refresh syncs the user's key connections now (each at most every 5 s).
  fastify.post('/broker/refresh', async (request) => {
    const now = new Date()
    const rows = await syncableConnections(prisma, userId(request), { now }) // every provider that would sync, Schwab included
    if (rows.length && rows.every((r) => r.lastSyncedAt && now - new Date(r.lastSyncedAt) < 5_000)) return { data: { throttled: true, results: [] } }
    const results = await refreshUserConnections(prisma, userId(request), { now, log: request.log })
    return { data: { results: results.map(({ id, ok, imported, error, skipped }) => ({ id, ok, imported, error: error ?? null, skipped: skipped ?? null })) } }
  })
  fastify.post('/broker/fills/:id/reassign', async (request, reply) => {
    try {
      const eventId = String(request.body?.eventId ?? '')
      if (!eventId) return reply.code(400).send({ error: { code: 'BAD_REQUEST', message: 'Pick the block this fill belongs to' } })
      return { data: await reassignBrokerFill(prisma, { userId: userId(request), fillId: request.params.id, eventId, ipAddress: request.ip ?? null }) }
    } catch (err) { return fail(reply, err) }
  })
  fastify.post('/broker/positions/:id/mental-stop', async (request, reply) => {
    try { return { data: await markMentalStop(prisma, { userId: userId(request), positionId: request.params.id }) } } catch (err) { return fail(reply, err) }
  })

  // Slice 2A execution, SHADOW only: intents are recorded as "Shadow · not sent"; no route reaches a broker.
  // Every mutating route re-runs the server-side gates; the browser preview is never authoritative.
  fastify.get('/execution/status', async (request) => ({ data: await executionStatus(prisma, { userId: userId(request) }) }))
  fastify.post('/execution/opt-in', async (request) => {
    const on = request.body?.on === true
    const state = await setExecutionOptIn(prisma, { userId: userId(request), on })
    return { data: { optedIn: Boolean(state.optedInAt) } }
  })
  fastify.post('/execution/one-click', async (request, reply) => {
    const planId = String(request.body?.planId ?? '')
    const planVersion = Number(request.body?.planVersion)
    if (!planId || !Number.isInteger(planVersion)) return reply.code(400).send({ error: { code: 'BAD_REQUEST', message: 'planId and planVersion are required' } })
    try {
      const ev = await prisma.calendarEvent.findUnique({ where: { id: planId }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } })
      const current = ev?.userId === userId(request) ? ev.versions?.[0] : null
      // The confirmed ticket must be the plan as it is now: an edit since the preview is a new intent.
      if (!current || Number(current.version) !== planVersion) return reply.code(409).send({ error: { code: 'PLAN_CHANGED', message: 'This block changed since you opened the ticket. Review it again.' } })
      const m = executionMode()
      const r = m.mode === 'paper'
        ? await runPaperOneClick(prisma, { userId: userId(request), eventId: planId, planVersion, log: request.log })
        : await runShadowIntent(prisma, { userId: userId(request), eventId: planId, intent: 'one_click', log: request.log })
      if (!r.ok) return reply.code(409).send({ error: { code: r.reason, message: `Not sent: ${r.reason}`, detail: r.detail } })
      return { data: r }
    } catch (err) { return fail(reply, err) }
  })
  fastify.post('/execution/paper/cancel', async (request, reply) => {
    try {
      const brokerOrderId = String(request.body?.brokerOrderId ?? '').trim()
      if (!brokerOrderId) return reply.code(400).send({ error: { code: 'BAD_REQUEST', message: 'brokerOrderId is required' } })
      return { data: await cancelPaperOrder(prisma, { userId: userId(request), brokerOrderId }) }
    } catch (err) { return fail(reply, err) }
  })
  fastify.post('/execution/paper/reconcile', async (request, reply) => {
    try {
      const clientOrderId = String(request.body?.clientOrderId ?? '').trim()
      if (!clientOrderId) return reply.code(400).send({ error: { code: 'BAD_REQUEST', message: 'clientOrderId is required' } })
      return { data: await reconcilePaperOrder(prisma, { userId: userId(request), clientOrderId }) }
    } catch (err) { return fail(reply, err) }
  })
  fastify.post('/execution/arm-auto', async (request, reply) => {
    try {
      const planId = String(request.body?.planId ?? '')
      if (!planId) return reply.code(400).send({ error: { code: 'BAD_REQUEST', message: 'planId is required' } })
      const r = await armAuto(prisma, { userId: userId(request), eventId: planId, on: request.body?.on !== false })
      return { data: { planId, mode: r.current.mode, planVersion: r.current.version, changed: r.changed } }
    } catch (err) { return fail(reply, err) }
  })
  fastify.post('/execution/pause', async (request) => {
    const s = await pauseExecution(prisma, { userId: userId(request) })
    return { data: { paused: true, pausedAt: s.pausedAt } }
  })
  fastify.post('/execution/resume', async (request) => {
    await resumeExecution(prisma, { userId: userId(request) })
    return { data: { paused: false } }
  })

  fastify.get('/brief', async (request, reply) => {
    try {
      const session = parseSession(request.query?.session)
      return { data: deskBriefFromDay(await loadDay(prisma, { userId: userId(request), session, sharedIex: sharedIex(request) })) }
    } catch (err) { return fail(reply, err) }
  })

  // SPY · QQQ · IWM previous close and 5-session-ago close for the News backdrop: ?session=YYYY-MM-DD
  fastify.get('/backdrop', async (request, reply) => {
    try {
      const session = parseSession(request.query?.session)
      return { data: { ...(await loadBackdrop({ session, fetchBars })), macro: upcomingMacro(session) } }
    } catch (err) { return fail(reply, err) }
  })

  // Settings (L5): risk limits (stricter now, looser next session while a session is active), display, watchlist.
  fastify.get('/settings', async (request, reply) => {
    try { return { data: await loadSettings(prisma, { userId: userId(request), deps: symbolDeps }) } } catch (err) { return fail(reply, err) }
  })
  fastify.put('/settings/risk', async (request, reply) => {
    try { return { data: await updateRisk(prisma, { userId: userId(request), changes: request.body ?? {} }) } } catch (err) { return fail(reply, err) }
  })
  fastify.put('/settings/preferences', async (request, reply) => {
    try { return { data: await updatePreferences(prisma, { userId: userId(request), changes: request.body ?? {} }) } } catch (err) { return fail(reply, err) }
  })
  fastify.put('/settings/watchlist', async (request, reply) => {
    try { return { data: await updateWatchlist(prisma, { userId: userId(request), symbols: request.body?.symbols, deps: symbolDeps }) } } catch (err) { return fail(reply, err) }
  })

  // Autocomplete for adding stocks: ?q=app → [{ symbol, name, exchange, core }]. Only listed US stocks and ETFs.
  fastify.get('/symbols/search', async (request, reply) => {
    try { return { data: await searchSymbols(prisma, request.query?.q, { listAssets: symbolDeps.listAssets }) } } catch (err) { return fail(reply, err) }
  })

  // L7: look a ticker up (validates; a new one gets daily context only) and say what the desk can do for it.
  fastify.get('/symbols/:symbol', async (request, reply) => {
    try {
      const v = await adHocSymbol(prisma, { symbol: request.params.symbol, deps: symbolDeps })
      const [caps] = await capabilitiesFor(prisma, [v.symbol], { deps: symbolDeps })
      return { data: caps }
    } catch (err) { return fail(reply, err) }
  })

  // Alpha Engine multi-session backdrop (price_range, base_rate_table, market_regime) for /live ContextStrip:
  // ?symbol=NVDA&session=YYYY-MM-DD. Core 10 only; expanded tickers return covered: false gracefully.
  fastify.get('/market-context', async (request, reply) => {
    try {
      const session = parseSession(request.query?.session)
      const symbol = normalize(request.query?.symbol)
      if (!symbol || !(await knownSymbol(prisma, symbol))) {
        return reply.code(400).send({ error: { code: 'UNKNOWN_SYMBOL', message: 'Unknown stock' } })
      }
      return { data: await aeContextFor(symbol, { session }) }
    } catch (err) { return fail(reply, err) }
  })

  fastify.get('/news', async (request, reply) => {
    try {
      const hours = Math.min(48, Math.max(1, Math.round(Number(request.query?.hours)) || 48))
      const symbol = normalize(request.query?.symbol)
      const desk = await loadWatchlist(prisma, userId(request))
      if (symbol !== 'ALL' && !desk.includes(symbol) && !(await knownSymbol(prisma, symbol))) throw new NewsError('Unknown stock', 'UNKNOWN_SYMBOL', 400)
      return { data: await newsFor(symbol, { hours, desk: [...new Set([...desk, ...(symbol === 'ALL' ? [] : [symbol])])] }) }
    } catch (err) {
      if (err instanceof NewsError) return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message } })
      return fail(reply, err)
    }
  })

  // Ask AI (desk partner). Off unless V2_AI_ENABLED=true; every call goes through the $25/month governor.
  const governor = deskGovernor({ prisma })
  const aiFail = (reply, err) => (err?.statusCode && err.statusCode < 600
    ? reply.code(err.statusCode).send({ error: { code: err.code ?? 'AI_ERROR', message: err.message } })
    : fail(reply, err))
  // Only what the desk needs: whether Partner AI is on and which model. App-wide spend is not every user's business.
  fastify.get('/ai/usage', async () => ({ data: { enabled: process.env.V2_AI_ENABLED === 'true', model: governor.model } }))
  fastify.get('/ai/thread', async (request, reply) => {
    try {
      return { data: await thread(prisma, { userId: userId(request), session: parseSession(request.query?.session) }) }
    } catch (err) { return aiFail(reply, err) }
  })
  fastify.post('/ai/turn', async (request, reply) => {
    try {
      const b = request.body ?? {}
      return { data: await runDeskTurn(prisma, { userId: userId(request), session: parseSession(b.session), message: b.message, action: b.action ?? 'chat', selectedId: b.selectedId ?? null, days: b.days }, liveDeps({ governor })) }
    } catch (err) { return aiFail(reply, err) }
  })

  // Partner panel feed: system messages (no AI) and Ask AI turns in one timeline. Works with AI off.
  fastify.get('/feed', async (request, reply) => {
    try {
      return { data: await loadFeed(prisma, { userId: userId(request), session: parseSession(request.query?.session) }) }
    } catch (err) { return fail(reply, err) }
  })
  fastify.post('/feed/qa', async (request, reply) => {
    try {
      const b = request.body ?? {}
      return { data: await askCanned(prisma, { userId: userId(request), session: parseSession(b.session), key: b.key }) }
    } catch (err) { return fail(reply, err) }
  })
  fastify.post('/feed/:id/dismiss', async (request, reply) => {
    try { return { data: await dismissMessage(prisma, { userId: userId(request), id: request.params.id }) } } catch (err) { return fail(reply, err) }
  })

  fastify.post('/ai/turns/:id/proposal', async (request, reply) => {
    try {
      governor.assertEnabled()
      return { data: await decideProposal(prisma, { userId: userId(request), turnId: request.params.id, decision: request.body?.decision }) }
    } catch (err) { return aiFail(reply, err) }
  })

  fastify.get('/chart', async (request, reply) => {
    try {
      const session = parseSession(request.query?.session)
      const symbol = normalize(request.query?.symbol)
      if (!(await knownSymbol(prisma, symbol))) return reply.code(400).send({ error: { code: 'UNKNOWN_SYMBOL', message: 'Unknown stock' } })
      markViewed(prisma, symbol) // Live has it open: the stream allocator's second priority
      const chart = await loadChart(prisma, { symbol, session, fetchBars })
      return { data: sharedIex(request) ? chart : stripLiveIexFromChart(chart) }
    } catch (err) { return fail(reply, err) }
  })
  // ─── Alert channels: Web Push devices + Discord / Telegram webhooks (SPEC_PUSH_ALERTS_AND_RITUALS.md §2.6) ───
  fastify.get('/alerts/channels', async (request, reply) => {
    try { return { data: await listChannels(prisma, userId(request)) } } catch (err) { return fail(reply, err) }
  })
  fastify.post('/alerts/push-subscriptions', async (request, reply) => {
    try { return { data: await savePushSubscription(prisma, userId(request), request.body ?? {}) } } catch (err) { return fail(reply, err) }
  })
  fastify.delete('/alerts/push-subscriptions/:id', async (request, reply) => {
    try { return { data: await removePushSubscription(prisma, userId(request), request.params.id) } } catch (err) { return fail(reply, err) }
  })
  fastify.post('/alerts/webhooks', async (request, reply) => {
    try { return { data: await createWebhook(prisma, userId(request), request.body ?? {}) } } catch (err) { return fail(reply, err) }
  })
  fastify.patch('/alerts/webhooks/:id', async (request, reply) => {
    try { return { data: await updateWebhook(prisma, userId(request), request.params.id, request.body ?? {}) } } catch (err) { return fail(reply, err) }
  })
  fastify.delete('/alerts/webhooks/:id', async (request, reply) => {
    try { return { data: await deleteWebhook(prisma, userId(request), request.params.id) } } catch (err) { return fail(reply, err) }
  })
  fastify.patch('/alerts/preferences', async (request, reply) => {
    try { return { data: await saveAlertPreferences(prisma, userId(request), request.body ?? {}) } } catch (err) { return fail(reply, err) }
  })
  // 3 test pings a minute per user.
  const testPings = new Map()
  fastify.post('/alerts/test', async (request, reply) => {
    const uid = userId(request)
    const at = Date.now()
    const recent = (testPings.get(uid) ?? []).filter((t) => at - t < 60_000)
    if (recent.length >= 3) {
      return reply.code(429).header('retry-after', String(Math.ceil((60_000 - (at - recent[0])) / 1000)))
        .send({ error: { code: 'RATE_LIMITED', message: 'Three test pings a minute. Try again shortly.' } })
    }
    testPings.set(uid, [...recent, at])
    try { return { data: await sendTestPing(prisma, uid, { webPush }) } } catch (err) { return fail(reply, err) }
  })
  // Alerts for the bell / browser notifications: ?since=<iso>
  fastify.get('/review/weekly', async (request, reply) => {
    try {
      const days = request.query?.days != null ? Number(request.query.days) : 7
      return { data: await loadWeeklyReview(prisma, { userId: userId(request), days }) }
    } catch (err) { return fail(reply, err) }
  })
  fastify.get('/alerts', async (request, reply) => {
    try {
      return { data: await listAlerts(prisma, { userId: userId(request), since: request.query?.since }) }
    } catch (err) { return fail(reply, err) }
  })
}
