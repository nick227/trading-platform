import { get, post, put } from './client'

// Read functions accept { signal } (an AbortSignal) so a superseded request can be cancelled.
export async function fetchAdminOverview({ signal } = {}) {
  return get('/admin/overview', {}, { signal })
}

export async function fetchAdminActivity({ limit = 50, offset = 0, category = null } = {}) {
  const params = { limit, offset }
  if (category) params.category = category
  return get('/admin/activity', params)
}

export async function fetchAdminUsers({ limit = 20, offset = 0, search = '', signal } = {}) {
  const params = { limit, offset }
  if (search) params.search = search
  return get('/admin/users', params, { signal })
}

export async function fetchAdminAuditLogs({ limit = 50, offset = 0, action = null, targetType = null, adminId = null } = {}) {
  const params = { limit, offset }
  if (action) params.action = action
  if (targetType) params.targetType = targetType
  if (adminId) params.adminId = adminId
  return get('/admin/audit-log', params)
}

export async function fetchAdminBots({ limit = 20, offset = 0, search = '', status = null, botType = null, signal } = {}) {
  const params = { limit, offset }
  if (search) params.search = search
  if (status) params.status = status
  if (botType) params.botType = botType
  return get('/admin/bots', params, { signal })
}

export async function fetchAdminBotDetail(botId) {
  return get(`/admin/bots/${encodeURIComponent(botId)}`)
}

export async function toggleAdminBot(botId) {
  return post(`/admin/bots/${encodeURIComponent(botId)}/toggle`)
}

export async function fetchAdminExecutions({ limit = 50, offset = 0, status = null, ticker = null, botId = null, signal } = {}) {
  const params = { limit, offset }
  if (status) params.status = status
  if (ticker) params.ticker = ticker
  if (botId) params.botId = botId
  return get('/admin/executions', params, { signal })
}

export async function cancelAdminExecution(executionId, reason) {
  return post(`/admin/executions/${encodeURIComponent(executionId)}/cancel`, { reason })
}

export async function updateAdminUserRole(userId, role) {
  return put(`/admin/users/${encodeURIComponent(userId)}/role`, { role })
}

export async function updateAdminUserStatus(userId, status) {
  return put(`/admin/users/${encodeURIComponent(userId)}/status`, { status })
}

export async function fetchAdminUserDrilldown(userId) {
  return get(`/admin/users/${encodeURIComponent(userId)}/drilldown`)
}

export async function setAdminEmergencyStop({ active, reason, targetUserId }) {
  return post('/admin/controls/emergency-stop', { active, reason, targetUserId })
}

export async function runAdminMarketOpen() {
  return post('/admin/controls/run-market-open')
}

export async function runAdminAiResearch(options = {}) {
  return post('/admin/controls/run-ai-research', options)
}

export async function runAdminEvidenceSync() {
  return post('/admin/controls/sync-evidence')
}

export async function cleanupAdminWorkers(retentionMinutes = 10) {
  return post('/admin/controls/cleanup-workers', { retentionMs: retentionMinutes * 60 * 1000 })
}

export async function fetchAdminAiCycles({ limit = 20, offset = 0, session = null, isReplay = null } = {}) {
  const params = { limit, offset }
  if (session) params.session = session
  if (isReplay !== null) params.isReplay = isReplay
  return get('/admin/ai/cycles', params)
}

export async function fetchAdminAiCycleDetail(cycleId) {
  return get(`/admin/ai/cycles/${encodeURIComponent(cycleId)}`)
}

export async function fetchAdminAiDecisions({ symbol = null, action = null, session = null, limit = 50, offset = 0 } = {}) {
  const params = { limit, offset }
  if (symbol) params.symbol = symbol
  if (action) params.action = action
  if (session) params.session = session
  return get('/admin/ai/decisions', params)
}

export async function fetchAdminMarketDataDiagnostics({ session = null, signal } = {}) {
  const params = {}
  if (session) params.session = session
  return get('/admin/market-data/diagnostics', params, { signal })
}

export async function revalidateAdminMarketFeed({ session = null } = {}) {
  return post('/admin/market-data/revalidate', { session })
}

export async function fetchAdminResearchDiagnostics() {
  return get('/admin/research/pipeline-diagnostics')
}

export async function fetchAdminEvidenceStorage() {
  return get('/admin/controls/evidence-storage')
}

export async function compactAdminEvidence() {
  return post('/admin/controls/compact-evidence')
}

export async function fetchAdminBrokerFleetStatus({ signal } = {}) {
  return get('/admin/broker/fleet-status', {}, { signal })
}

export async function triggerAdminBrokerReconcileAll() {
  return post('/admin/broker/reconcile-all')
}

export async function fetchAdminPlatformFleet() {
  return get('/admin/platform-fleet')
}

export async function pauseAdminPlatformFleet() {
  return post('/admin/platform-fleet/pause-all')
}

export async function resumeAdminPlatformFleet() {
  return post('/admin/platform-fleet/resume-all')
}

export async function updateAdminPlatformBotConfig(botId, patch) {
  return put(`/admin/platform-fleet/${encodeURIComponent(botId)}/config`, patch)
}

export async function setAdminPlatformBotBroadcasting(botId, broadcasting) {
  return post(`/admin/platform-fleet/${encodeURIComponent(botId)}/broadcasting`, { broadcasting })
}

export async function runAdminPlatformBotDiagnostic(botId) {
  return post(`/admin/platform-fleet/${encodeURIComponent(botId)}/diagnostic-run`, {})
}

export async function compareAdminFleetExperiments(options = {}) {
  return post('/admin/platform-fleet/experiments/compare', options)
}

export async function fetchAdminMarketDataHealth({ signal } = {}) {
  return get('/admin/market-data/health', {}, { signal })
}
