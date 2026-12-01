import { route } from './helpers/routeWrapper.js'
import { requireAdmin, requireRole } from '../middleware/requireAdmin.js'
import { logAdminAction } from '../services/adminService.js'
import {
  addCoreSecurity,
  listCore,
  paperTradable,
  removeCoreSecurity,
  reorderCoreSecurities
} from '../services/securities/stockDirectory.js'

function present(row) {
  return { symbol: row.symbol, name: row.name, kind: row.kind, priority: row.priority, paperTradable: paperTradable(row.symbol) }
}

export default async function adminSecurityRoutes(app) {
  app.get('/securities', { preHandler: [requireAdmin] }, route(async () => {
    const items = (await listCore()).map(present)
    return { data: { items } }
  }))

  app.post('/securities', { preHandler: [requireRole(['admin'])] }, route(async request => {
    const row = await addCoreSecurity(request.body?.symbol)
    await logAdminAction({
      adminId: request.user.id,
      action: 'core_security_add',
      targetType: 'core_security',
      targetId: row.symbol,
      ipAddress: request.ip
    })
    return { data: present(row) }
  }))

  app.delete('/securities/:symbol', { preHandler: [requireRole(['admin'])] }, route(async request => {
    const result = await removeCoreSecurity(request.params.symbol)
    await logAdminAction({
      adminId: request.user.id,
      action: 'core_security_remove',
      targetType: 'core_security',
      targetId: result.symbol,
      ipAddress: request.ip
    })
    return { data: result }
  }))

  app.put('/securities/order', { preHandler: [requireRole(['admin'])] }, route(async request => {
    const items = (await reorderCoreSecurities(request.body?.symbols ?? [])).map(present)
    await logAdminAction({
      adminId: request.user.id,
      action: 'core_security_reorder',
      targetType: 'core_security',
      targetId: null,
      payload: { symbols: items.map(item => item.symbol) },
      ipAddress: request.ip
    })
    return { data: { items } }
  }))
}
