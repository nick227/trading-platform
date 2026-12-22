/**
 * The CadenceDesk /admin sections added to GET /api/admin/overview: invites, waitlist and the backfill queue.
 * Additive fields only — the legacy overview keys (including workers: { …, list }) are left as they are.
 */
import { backfillBucket } from '../../v2/symbols.js'
import { inviteView } from './invites.js'

const BACKFILL_RATE_LIMIT = 120

export async function backfillSection(db) {
  const rows = await db.symbolBackfillStatus.findMany({ orderBy: { updatedAt: 'desc' } }).catch(() => [])
  const counts = { queued: 0, warming: 0, ready: 0, failed: 0 }
  for (const r of rows) if (counts[r.status] !== undefined) counts[r.status] += 1
  const { tokens } = backfillBucket.stats()
  return {
    ratePerMin: Math.max(0, Math.round(BACKFILL_RATE_LIMIT - tokens)),
    rateLimit: BACKFILL_RATE_LIMIT,
    counts,
    rows: rows.filter((r) => r.status !== 'ready' && r.tier !== 'ad_hoc').map((r) => ({
      symbol: r.symbol,
      status: r.status,
      storedSessions: r.storedSessions,
      progressPct: r.progressPct,
      lastError: r.lastError ?? null,
      updatedAt: r.updatedAt ? new Date(r.updatedAt).toISOString() : null,
    })),
  }
}

export async function invitesSection(db, now = new Date()) {
  const rows = await db.inviteCode.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }).catch(() => [])
  return rows.map((r) => inviteView(r, now))
}

export async function waitlistSection(db) {
  const rows = await db.waitlistEntry.findMany({ orderBy: { createdAt: 'asc' }, take: 500 }).catch(() => [])
  return rows.map((w) => ({
    id: w.id,
    email: w.email,
    primaryBroker: w.primaryBroker ?? null,
    topRuleHelp: w.topRuleHelp ?? null,
    typicalHours: w.typicalHours ?? null,
    status: w.status,
    invitedAt: w.invitedAt ? new Date(w.invitedAt).toISOString() : null,
    createdAt: w.createdAt ? new Date(w.createdAt).toISOString() : null,
  }))
}

/**
 * Sections for the overview. Invite codes and waitlist emails are admin-only; an operator still gets the
 * backfill queue (no user data in it).
 */
export async function shellAdminSections(db, { role }) {
  const [backfill, invites, waitlist] = await Promise.all([
    backfillSection(db),
    role === 'admin' ? invitesSection(db) : null,
    role === 'admin' ? waitlistSection(db) : null,
  ])
  return { backfill, ...(role === 'admin' ? { invites, waitlist } : {}) }
}
