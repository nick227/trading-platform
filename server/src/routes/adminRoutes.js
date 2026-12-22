import { getMarketDataHealth } from '../services/marketDataHealth.js'
/**
 * Administrative Routes (/api/admin)
 * 
 * Provides endpoints for administrative monitoring, telemetry, user management,
 * and autonomous operational controls.
 * Guarded by requireAdmin (for read/monitoring) and requireRole(['admin']) (for mutations).
 */
import { requireAdmin, requireRole } from '../middleware/requireAdmin.js'
import { getPlatformFleetOverview, setPlatformFleetEnabled } from '../services/platformFleetService.js'
import {
  updatePlatformBotConfig,
  setPlatformProfileBroadcasting,
  runPlatformBotDiagnosticDryRun,
  compareHistoricalFleetExperiments
} from '../services/fleet/fleetAdminDiagnosticsService.js'
import {
  getAdminOverview,
  getAdminActivity,
  listAdminUsers,
  listAdminAuditLogs,
  listAdminBots,
  getAdminBotDetail,
  toggleAdminBot,
  listAdminExecutions,
  cancelAdminExecution,
  updateUserRole,
  updateUserStatus,
  getUserDrilldown,
  cleanupDeadWorkers,
  triggerAdminEmergencyStop,
  triggerMarketOpenJob,
  triggerAiDailyJob,
  triggerEvidenceSync,
  listAdminAiResearchCycles,
  getAdminAiCycleDetail,
  listAdminAiSymbolDecisions,
  getAdminMarketDataDiagnostics,
  revalidateAdminMarketFeed,
  getResearchPublicationDiagnostics,
  triggerEvidenceCompaction,
  getEvidenceStorageMetrics,
  getAdminBrokerFleetStatus,
  triggerAdminBrokerReconcileAll,
  logAdminAction
} from '../services/adminService.js'
import prisma from '../loaders/prisma.js'
import { shellAdminSections } from '../services/auth/adminShell.js'
import { createInvite, inviteFromWaitlist, inviteView, revokeInvite } from '../services/auth/invites.js'
import { sendEmail, templates } from '../services/auth/email.js'
import { AuthError } from '../services/auth/tokens.js'
import { retryBackfill } from '../v2/symbols.js'
import { defaultSymbolDeps } from '../v2/ideaLabService.js'

export default async function adminRoutes(app) {
  app.get('/market-data/health', { preHandler: [requireAdmin] }, async () => ({ success: true, data: await getMarketDataHealth() }))
  // GET /api/admin/overview — High-level platform health, counts, and pipeline status
  app.get('/overview', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const data = await getAdminOverview()
      // CadenceDesk /admin sections, additive (legacy keys such as workers.list keep their shape).
      Object.assign(data, await shellAdminSections(prisma, { role: request.user?.role }))
      return reply.send({ success: true, data })
    } catch (err) {
      app.log.error(err, 'Failed to fetch admin overview')
      return reply.code(500).send({
        success: false,
        error: { code: 'ADMIN_OVERVIEW_ERROR', message: err.message }
      })
    }
  })

  // GET /api/admin/activity — Unified live stream of bot events and execution audits
  app.get('/activity', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const { limit, offset, category } = request.query || {}
      const data = await getAdminActivity({ limit, offset, category })
      return reply.send({ success: true, data })
    } catch (err) {
      app.log.error(err, 'Failed to fetch admin activity')
      return reply.code(500).send({
        success: false,
        error: { code: 'ADMIN_ACTIVITY_ERROR', message: err.message }
      })
    }
  })

  // GET /api/admin/users — Paginated list of users and their roles (Admin & Operator)
  app.get('/users', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const { limit, offset, search, q } = request.query || {}
      const data = await listAdminUsers({ limit, offset, search: search ?? q })
      return reply.send({ success: true, data })
    } catch (err) {
      app.log.error(err, 'Failed to list users')
      return reply.code(500).send({
        success: false,
        error: { code: 'ADMIN_USERS_ERROR', message: err.message }
      })
    }
  })

  // GET /api/admin/users/:id/drilldown — Comprehensive support view of user portfolios, bots, and trades
  app.get('/users/:id/drilldown', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const { id } = request.params
      const data = await getUserDrilldown({ targetUserId: id })
      return reply.send({ success: true, data })
    } catch (err) {
      app.log.warn({ err: err.message, userId: request.params.id }, 'User drilldown lookup failed')
      return reply.code(404).send({
        success: false,
        error: { code: 'USER_NOT_FOUND', message: err.message }
      })
    }
  })

  // GET /api/admin/audit-log — Immutable record of administrative mutations (Admin & Operator)
  app.get('/audit-log', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const { limit, offset, action, targetType, adminId } = request.query || {}
      const data = await listAdminAuditLogs({ limit, offset, action, targetType, adminId })
      return reply.send({ success: true, data })
    } catch (err) {
      app.log.error(err, 'Failed to list audit logs')
      return reply.code(500).send({
        success: false,
        error: { code: 'ADMIN_AUDIT_ERROR', message: err.message }
      })
    }
  })

  // GET /api/admin/bots — Paginated query of bots across users and platform (Admin & Operator)
  app.get('/bots', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const { limit, offset, search, status, botType } = request.query || {}
      const data = await listAdminBots({ limit, offset, search, status, botType })
      return reply.send({ success: true, data })
    } catch (err) {
      app.log.error(err, 'Failed to list bots')
      return reply.code(500).send({
        success: false,
        error: { code: 'ADMIN_BOTS_ERROR', message: err.message }
      })
    }
  })

  // GET /api/admin/bots/:id — Deep inspection of bot config, portfolio, and event logs
  app.get('/bots/:id', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const { id } = request.params
      const data = await getAdminBotDetail({ botId: id })
      return reply.send({ success: true, data })
    } catch (err) {
      app.log.warn({ err: err.message, botId: request.params.id }, 'Bot detail lookup failed')
      return reply.code(404).send({
        success: false,
        error: { code: 'BOT_NOT_FOUND', message: err.message }
      })
    }
  })

  // GET /api/admin/executions — Real-time order blotter across all platform bots & users
  app.get('/executions', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const { limit, offset, status, ticker, botId } = request.query || {}
      const data = await listAdminExecutions({ limit, offset, status, ticker, botId })
      return reply.send({ success: true, data })
    } catch (err) {
      app.log.error(err, 'Failed to list executions')
      return reply.code(500).send({
        success: false,
        error: { code: 'ADMIN_EXECUTIONS_ERROR', message: err.message }
      })
    }
  })

  // Strict admin guard for state-changing operational mutations
  const adminOnly = requireRole(['admin'])

  // Helper to extract client IP safely
  const getIp = (req) => req.headers['x-forwarded-for'] || req.ip || null

  // POST /api/admin/executions/:id/cancel — Administrative cancellation of pending order
  app.post('/executions/:id/cancel', { preHandler: [adminOnly] }, async (request, reply) => {
    try {
      const { id } = request.params
      const { reason } = request.body || {}
      const updated = await cancelAdminExecution({
        executionId: id,
        reason,
        actorUserId: request.user.id,
        ipAddress: getIp(request)
      })
      return reply.send({ success: true, data: updated, execution: updated })
    } catch (err) {
      app.log.error(err, 'Failed to cancel execution')
      return reply.code(400).send({
        success: false,
        error: { code: 'EXECUTION_CANCEL_ERROR', message: err.message }
      })
    }
  })

  // POST /api/admin/bots/:id/toggle — Individual bot pause/resume switch
  app.post('/bots/:id/toggle', { preHandler: [adminOnly] }, async (request, reply) => {
    try {
      const { id } = request.params
      const updated = await toggleAdminBot({
        botId: id,
        actorUserId: request.user.id,
        ipAddress: getIp(request)
      })
      return reply.send({ success: true, data: updated, bot: updated })
    } catch (err) {
      app.log.error(err, 'Failed to toggle bot')
      return reply.code(400).send({
        success: false,
        error: { code: 'BOT_TOGGLE_ERROR', message: err.message }
      })
    }
  })

  // PUT /api/admin/users/:id/role — Change a user's role
  app.put('/users/:id/role', { preHandler: [adminOnly] }, async (request, reply) => {
    const { id } = request.params
    const { role } = request.body || {}

    if (!role) {
      return reply.code(400).send({
        success: false,
        error: { code: 'INVALID_INPUT', message: 'role is required' }
      })
    }

    try {
      const user = await updateUserRole({
        targetUserId: id,
        newRole: role,
        actorUserId: request.user.id
      })
      return reply.send({ success: true, data: user, user })
    } catch (err) {
      app.log.warn({ err: err.message, targetUserId: id, role }, 'Failed to update user role')
      return reply.code(400).send({
        success: false,
        error: { code: 'UPDATE_ROLE_ERROR', message: err.message }
      })
    }
  })

  // PUT|POST /api/admin/users/:id/status — Suspend or reactivate user account (suspending ends every session)
  const setUserStatus = async (request, reply) => {
    const { id } = request.params
    const { status } = request.body || {}

    if (!status) {
      return reply.code(400).send({
        success: false,
        error: { code: 'INVALID_INPUT', message: 'status is required' }
      })
    }

    try {
      const user = await updateUserStatus({
        targetUserId: id,
        newStatus: status,
        actorUserId: request.user.id,
        ipAddress: getIp(request)
      })
      return reply.send({ success: true, data: user, user })
    } catch (err) {
      app.log.warn({ err: err.message, targetUserId: id, status }, 'Failed to update user status')
      return reply.code(400).send({
        success: false,
        error: { code: 'UPDATE_STATUS_ERROR', message: err.message }
      })
    }
  }
  app.put('/users/:id/status', { preHandler: [adminOnly] }, setUserStatus)
  app.post('/users/:id/status', { preHandler: [adminOnly] }, setUserStatus)

  // POST /api/admin/controls/emergency-stop — Activate or clear emergency stop
  app.post('/controls/emergency-stop', { preHandler: [adminOnly] }, async (request, reply) => {
    const { active, reason, targetUserId } = request.body || {}

    if (typeof active !== 'boolean') {
      return reply.code(400).send({
        success: false,
        error: { code: 'INVALID_INPUT', message: 'active (boolean) is required' }
      })
    }

    try {
      const result = await triggerAdminEmergencyStop({
        active,
        reason,
        targetUserId,
        actorUserId: request.user.id,
        ipAddress: getIp(request)
      })
      return reply.send({ success: true, data: result, result })
    } catch (err) {
      app.log.error(err, 'Emergency stop execution failed')
      return reply.code(500).send({
        success: false,
        error: { code: 'EMERGENCY_STOP_ERROR', message: err.message }
      })
    }
  })

  // POST /api/admin/controls/run-market-open — Trigger market open paper fill processing
  app.post('/controls/run-market-open', { preHandler: [adminOnly] }, async (request, reply) => {
    try {
      const result = await triggerMarketOpenJob({
        actorUserId: request.user.id,
        ipAddress: getIp(request)
      })
      return reply.send({ success: true, data: result, result })
    } catch (err) {
      app.log.error(err, 'Market open job execution failed')
      return reply.code(500).send({
        success: false,
        error: { code: 'JOB_EXECUTION_ERROR', message: err.message }
      })
    }
  })

  // POST /api/admin/controls/run-ai-research — Trigger daily AI research & decision cycle
  app.post('/controls/run-ai-research', { preHandler: [adminOnly] }, async (request, reply) => {
    const { session, provider, dryRun, apiKey } = request.body || {}
    try {
      const result = await triggerAiDailyJob({
        session,
        provider,
        dryRun,
        apiKey,
        actorUserId: request.user.id,
        ipAddress: getIp(request)
      })
      return reply.send({ success: true, data: result, result })
    } catch (err) {
      app.log.error(err, 'AI research job execution failed')
      return reply.code(500).send({
        success: false,
        error: { code: 'JOB_EXECUTION_ERROR', message: err.message }
      })
    }
  })

  // POST /api/admin/controls/sync-evidence — Trigger strategy evidence sync
  app.post('/controls/sync-evidence', { preHandler: [adminOnly] }, async (request, reply) => {
    try {
      const { force = true } = request.body || {}
      const result = await triggerEvidenceSync({
        actorUserId: request.user.id,
        ipAddress: getIp(request),
        force
      })
      return reply.send({ success: true, data: result, result })
    } catch (err) {
      app.log.error(err, 'Evidence sync failed')
      return reply.code(500).send({
        success: false,
        error: { code: 'JOB_EXECUTION_ERROR', message: err.message }
      })
    }
  })

  // POST /api/admin/controls/compact-evidence — Trigger strategy evidence compaction
  app.post('/controls/compact-evidence', { preHandler: [adminOnly] }, async (request, reply) => {
    try {
      const result = await triggerEvidenceCompaction({
        actorUserId: request.user.id,
        ipAddress: getIp(request)
      })
      return reply.send({ success: true, data: result, result })
    } catch (err) {
      app.log.error(err, 'Evidence compaction failed')
      return reply.code(500).send({
        success: false,
        error: { code: 'EVIDENCE_COMPACTION_ERROR', message: err.message }
      })
    }
  })

  // GET /api/admin/controls/evidence-storage — Strategy evidence storage footprint metrics
  app.get('/controls/evidence-storage', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const data = await getEvidenceStorageMetrics()
      return reply.send({ success: true, data })
    } catch (err) {
      app.log.error(err, 'Failed to fetch evidence storage metrics')
      return reply.code(500).send({
        success: false,
        error: { code: 'EVIDENCE_STORAGE_ERROR', message: err.message }
      })
    }
  })

  // POST /api/admin/controls/cleanup-workers — Clean up stale worker status records
  app.post('/controls/cleanup-workers', { preHandler: [adminOnly] }, async (request, reply) => {
    const { retentionMs } = request.body || {}
    try {
      const result = await cleanupDeadWorkers({
        retentionMs: retentionMs ? Number(retentionMs) : undefined,
        actorUserId: request.user.id,
        ipAddress: getIp(request)
      })
      return reply.send({ success: true, data: result, result })
    } catch (err) {
      app.log.error(err, 'Worker cleanup failed')
      return reply.code(500).send({
        success: false,
        error: { code: 'CLEANUP_ERROR', message: err.message }
      })
    }
  })

  // GET /api/admin/platform-fleet — TradeLoom's own paper bots: state, stop, AI spend
  app.get('/platform-fleet', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      return reply.send({ success: true, data: await getPlatformFleetOverview() })
    } catch (err) {
      app.log.error(err, 'Failed to read platform fleet health')
      return reply.code(500).send({ success: false, error: { code: 'ADMIN_PLATFORM_FLEET_ERROR', message: err.message } })
    }
  })

  // POST /api/admin/platform-fleet/pause-all | resume-all — every platform bot at once
  for (const [path, enabled] of [['pause-all', false], ['resume-all', true]]) {
    app.post(`/platform-fleet/${path}`, { preHandler: [adminOnly] }, async (request, reply) => {
      try {
        const result = await setPlatformFleetEnabled(enabled, { actorUserId: request.user.id })
        await logAdminAction({
          adminId: request.user.id, action: enabled ? 'platform_fleet_resumed' : 'platform_fleet_paused',
          targetType: 'system', targetId: 'platform', payload: result, ipAddress: getIp(request)
        })
        return reply.send({ success: true, data: result })
      } catch (err) {
        return reply.code(err.code === 'EMERGENCY_STOP_ACTIVE' ? 409 : 500).send({
          success: false, error: { code: err.code ?? 'ADMIN_PLATFORM_FLEET_ERROR', message: err.message }
        })
      }
    })
  }

  // PUT /api/admin/platform-fleet/:botId/config — update curated universe, cadence, and bounded notional cap
  app.put('/platform-fleet/:botId/config', { preHandler: [adminOnly] }, async (request, reply) => {
    try {
      const result = await updatePlatformBotConfig(request.params.botId, request.body ?? {}, { actorUserId: request.user.id })
      await logAdminAction({
        adminId: request.user.id,
        action: 'platform_fleet_config_updated',
        targetType: 'bot',
        targetId: request.params.botId,
        payload: { before: result.before, after: result.after },
        ipAddress: getIp(request)
      })
      return reply.send({ success: true, data: result })
    } catch (err) {
      return reply.code(err.statusCode ?? 500).send({
        success: false, error: { code: err.code ?? 'ADMIN_PLATFORM_FLEET_ERROR', message: err.message }
      })
    }
  })

  // POST /api/admin/platform-fleet/:botId/broadcasting — toggle linked public profile broadcasting
  app.post('/platform-fleet/:botId/broadcasting', { preHandler: [adminOnly] }, async (request, reply) => {
    try {
      const result = await setPlatformProfileBroadcasting(request.params.botId, request.body?.broadcasting, { actorUserId: request.user.id })
      await logAdminAction({
        adminId: request.user.id,
        action: 'platform_fleet_broadcasting_updated',
        targetType: 'bot',
        targetId: request.params.botId,
        payload: result,
        ipAddress: getIp(request)
      })
      return reply.send({ success: true, data: result })
    } catch (err) {
      return reply.code(err.statusCode ?? 500).send({
        success: false, error: { code: err.code ?? 'ADMIN_PLATFORM_FLEET_ERROR', message: err.message }
      })
    }
  })

  // POST /api/admin/platform-fleet/:botId/diagnostic-run — non-mutating readiness & risk dry run
  app.post('/platform-fleet/:botId/diagnostic-run', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const result = await runPlatformBotDiagnosticDryRun(request.params.botId)
      return reply.send({ success: true, data: result })
    } catch (err) {
      return reply.code(err.statusCode ?? 500).send({
        success: false, error: { code: err.code ?? 'ADMIN_PLATFORM_FLEET_ERROR', message: err.message }
      })
    }
  })

  // POST /api/admin/platform-fleet/experiments/compare — isolated daily_session_v1 historical comparison
  app.post('/platform-fleet/experiments/compare', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const result = await compareHistoricalFleetExperiments(request.body ?? {})
      return reply.send({ success: true, data: result })
    } catch (err) {
      return reply.code(err.statusCode ?? 500).send({
        success: false, error: { code: err.code ?? 'ADMIN_PLATFORM_FLEET_ERROR', message: err.message }
      })
    }
  })

  // GET /api/admin/ai/cycles — List autonomous AI research cycles with telemetry
  app.get('/ai/cycles', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const { limit, offset, session, isReplay } = request.query || {}
      const data = await listAdminAiResearchCycles({
        limit: limit ? Number(limit) : undefined,
        offset: offset ? Number(offset) : undefined,
        session,
        isReplay
      })
      return reply.send({ success: true, data })
    } catch (err) {
      app.log.error(err, 'Failed to list AI research cycles')
      return reply.code(500).send({
        success: false,
        error: { code: 'ADMIN_AI_CYCLES_ERROR', message: err.message }
      })
    }
  })

  // GET /api/admin/ai/cycles/:id — Explainability drilldown for a specific cycle
  app.get('/ai/cycles/:id', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const data = await getAdminAiCycleDetail(request.params.id)
      return reply.send({ success: true, data })
    } catch (err) {
      if (err.statusCode === 404) {
        return reply.code(404).send({
          success: false,
          error: { code: 'NOT_FOUND', message: err.message }
        })
      }
      app.log.error(err, 'Failed to get AI cycle detail')
      return reply.code(500).send({
        success: false,
        error: { code: 'ADMIN_AI_CYCLE_DETAIL_ERROR', message: err.message }
      })
    }
  })

  // GET /api/admin/ai/decisions — Searchable symbol-level decisions across cycles
  app.get('/ai/decisions', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const { symbol, action, session, limit, offset } = request.query || {}
      const data = await listAdminAiSymbolDecisions({
        symbol,
        action,
        session,
        limit: limit ? Number(limit) : undefined,
        offset: offset ? Number(offset) : undefined
      })
      return reply.send({ success: true, data })
    } catch (err) {
      app.log.error(err, 'Failed to list AI symbol decisions')
      return reply.code(500).send({
        success: false,
        error: { code: 'ADMIN_AI_DECISIONS_ERROR', message: err.message }
      })
    }
  })

  // GET /api/admin/market-data/diagnostics — Ticker feed health, freshness, and numerical checks
  app.get('/market-data/diagnostics', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const { session } = request.query || {}
      const data = await getAdminMarketDataDiagnostics({ session })
      return reply.send({ success: true, data })
    } catch (err) {
      app.log.error(err, 'Failed to get market data diagnostics')
      return reply.code(500).send({
        success: false,
        error: { code: 'ADMIN_MARKET_DATA_DIAGNOSTICS_ERROR', message: err.message }
      })
    }
  })

  // POST /api/admin/market-data/revalidate — Trigger live re-validation and log audit trail
  app.post('/market-data/revalidate', { preHandler: [adminOnly] }, async (request, reply) => {
    try {
      const { session } = request.body || {}
      const data = await revalidateAdminMarketFeed({
        session,
        actorUserId: request.user.id,
        ipAddress: getIp(request)
      })
      return reply.send({ success: true, data })
    } catch (err) {
      app.log.error(err, 'Failed to revalidate market feed')
      return reply.code(500).send({
        success: false,
        error: { code: 'ADMIN_MARKET_DATA_REVALIDATE_ERROR', message: err.message }
      })
    }
  })

  // GET /api/admin/research/pipeline-diagnostics — Research publication pipeline health and evidence diagnostics
  app.get('/research/pipeline-diagnostics', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const data = await getResearchPublicationDiagnostics()
      return reply.send({ success: true, data })
    } catch (err) {
      app.log.error(err, 'Failed to fetch research pipeline diagnostics')
      return reply.code(500).send({
        success: false,
        error: { code: 'RESEARCH_DIAGNOSTICS_ERROR', message: err.message }
      })
    }
  })

  // GET /api/admin/broker/fleet-status — Broker connection fleet stats and position drift
  app.get('/broker/fleet-status', { preHandler: [requireAdmin] }, async (request, reply) => {
    try {
      const data = await getAdminBrokerFleetStatus()
      return reply.send({ success: true, data })
    } catch (err) {
      app.log.error(err, 'Failed to fetch broker fleet status')
      return reply.code(500).send({
        success: false,
        error: { code: 'ADMIN_BROKER_FLEET_STATUS_ERROR', message: err.message }
      })
    }
  })

  // POST /api/admin/broker/reconcile-all — Trigger fleet-wide reconciliation sweep
  app.post('/broker/reconcile-all', { preHandler: [adminOnly] }, async (request, reply) => {
    try {
      const data = await triggerAdminBrokerReconcileAll({
        actorUserId: request.user.id,
        ipAddress: getIp(request)
      })
      return reply.send({ success: true, data })
    } catch (err) {
      app.log.error(err, 'Failed to trigger fleet broker reconciliation')
      return reply.code(500).send({
        success: false,
        error: { code: 'ADMIN_BROKER_RECONCILE_ALL_ERROR', message: err.message }
      })
    }
  })

  // ── CadenceDesk beta operations (Role.admin; every mutation writes AdminAuditLog) ──────────────────────

  const shellFail = (reply, err) => {
    if (err instanceof AuthError) return reply.code(err.statusCode).send({ success: false, error: { code: err.code, message: err.message } })
    throw err
  }
  const audit = (request, action, targetType, targetId, payload) =>
    logAdminAction({ adminId: request.user.id, action, targetType, targetId, payload, ipAddress: request.ip ?? null })

  // GET /api/admin/invites — newest first, with status (active | used | expired | revoked)
  app.get('/invites', { preHandler: [adminOnly] }, async () => {
    const rows = await prisma.inviteCode.findMany({ orderBy: { createdAt: 'desc' }, take: 200 })
    return { success: true, data: { invites: rows.map((r) => inviteView(r)) } }
  })

  // POST /api/admin/invites { maxUses, expiresAt?, note?, count? } — one code, or a batch of up to 50
  app.post('/invites', { preHandler: [adminOnly] }, async (request, reply) => {
    try {
      const { maxUses = 1, expiresAt = null, note = null, count = 1 } = request.body ?? {}
      const n = Number(count)
      if (!Number.isInteger(n) || n < 1 || n > 50) throw new AuthError('Create 1 to 50 codes at a time.', 'BAD_COUNT', 400)
      const created = []
      for (let i = 0; i < n; i++) created.push(await createInvite(prisma, { createdById: request.user.id, maxUses, expiresAt, note }))
      for (const inv of created) await audit(request, 'create_invite', 'invite_code', inv.id, { maxUses: inv.maxUses, expiresAt: inv.expiresAt, note: inv.note })
      const invites = created.map((r) => inviteView(r))
      return reply.code(201).send({ success: true, data: { invites, invite: invites[0] } })
    } catch (err) {
      return shellFail(reply, err)
    }
  })

  app.post('/invites/:id/revoke', { preHandler: [adminOnly] }, async (request, reply) => {
    try {
      const inv = await revokeInvite(prisma, { id: request.params.id })
      await audit(request, 'revoke_invite', 'invite_code', inv.id, { code: inv.code, usesCount: inv.usesCount })
      return { success: true, data: { invite: inviteView(inv) } }
    } catch (err) {
      return shellFail(reply, err)
    }
  })

  // POST /api/admin/waitlist/:id/invite — single-use code linked to the entry, entry → invited, invite emailed
  app.post('/waitlist/:id/invite', { preHandler: [adminOnly] }, async (request, reply) => {
    try {
      const { entry, invite } = await inviteFromWaitlist(prisma, { entryId: request.params.id, createdById: request.user.id })
      const mail = await sendEmail(templates.invite({ to: entry.email, code: invite.code }))
      await audit(request, 'issue_waitlist_invite', 'waitlist_entry', entry.id, { inviteCodeId: invite.id, emailSent: mail.sent })
      return { success: true, data: { invite: inviteView(invite), entry: { id: entry.id, status: entry.status }, emailSent: mail.sent } }
    } catch (err) {
      return shellFail(reply, err)
    }
  })

  // POST /api/admin/backfill/:symbol/retry — re-run a failed (or stuck) shared symbol backfill
  const symbolDeps = defaultSymbolDeps()
  app.post('/backfill/:symbol/retry', { preHandler: [adminOnly] }, async (request, reply) => {
    const result = await retryBackfill(prisma, request.params.symbol, symbolDeps)
    if (!result) return reply.code(404).send({ success: false, error: { code: 'NOT_FOUND', message: 'No backfill for that symbol.' } })
    if (!result.retried) {
      return reply.code(409).send({ success: false, error: { code: 'NOT_FAILED', message: `${result.row.symbol} is ${result.row.status}; only failed backfills can be retried.` } })
    }
    await audit(request, 'retry_backfill', 'symbol_backfill', result.row.symbol, { previousStatus: 'failed' })
    return { success: true, data: { symbol: result.row.symbol, status: result.row.status } }
  })
}
