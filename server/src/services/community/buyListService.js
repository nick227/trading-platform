/**
 * Owns a Buy List draft and freezes each publication as a new version.
 * Published versions are never updated.
 */
import { microsToDollars } from '../../domain/money.js'
import { CommunityConflictError, CommunityForbiddenError, CommunityNotFoundError, CommunityValidationError } from './errors.js'
import { asDraft, buyListContentHash, buyListVersionId, validateBuyList } from './buyList.js'
import { publicSlug } from './publicSlug.js'

function dollars(micros) {
  return microsToDollars(BigInt(micros))
}

function lineView(line) {
  return { symbol: line.symbol, side: line.side === 'sell' ? 'sell' : 'buy', amount: dollars(line.allocationMicros) }
}

function present(row, version) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug || publicSlug(row.name, 'list'),
    description: row.description,
    ownerUserId: row.ownerUserId,
    profileId: row.profileId,
    publisherKind: row.publisherKind,
    listKind: row.listKind || 'buy',
    sourceKind: row.sourceKind,
    snapshotAt: row.snapshotAt,
    lines: (row.lines || []).map(lineView),
    total: dollars(row.totalValueMicros),
    totalValueMicros: String(row.totalValueMicros),
    status: row.status,
    revision: row.revision,
    createdAt: row.createdAt,
    publishedAt: row.publishedAt,
    publication: version
      ? {
          id: version.id,
          version: version.version,
          name: version.name ?? row.name,
          description: version.description ?? row.description ?? '',
          listKind: version.listKind || row.listKind || 'buy',
          lines: (version.lines || []).map(lineView),
          total: dollars(version.totalValueMicros),
          sourceKind: version.sourceKind,
          snapshotAt: version.snapshotAt,
          createdAt: version.createdAt
        }
      : null,
    unpublishedEdits: version ? version.contentHash !== buyListContentHash(asDraft(row)) : false
  }
}

async function owned(db, actorUserId, id) {
  const row = await db.buyList.findUnique({ where: { id } })
  if (!row) throw new CommunityNotFoundError('Buy List not found')
  if (row.ownerUserId !== actorUserId) throw new CommunityForbiddenError('Only the owner can change this Buy List')
  return row
}

export function createBuyListService({ db } = {}) {
  return {
    async create(actorUserId, input, { actorIsPlatform = false } = {}) {
      if (input?.publisherKind === 'site' && !actorIsPlatform) {
        throw new CommunityForbiddenError('A site list is published by an administrator')
      }
      const draft = validateBuyList(input)
      if (draft.profileId) {
        const profile = await db.publicProfile.findUnique({ where: { id: draft.profileId } })
        if (!profile || profile.status !== 'active') throw new CommunityNotFoundError('Profile not found')
        if (profile.ownerUserId !== actorUserId && !actorIsPlatform) {
          throw new CommunityForbiddenError('Only the profile owner can attach this Buy List')
        }
      }
      const saved = await db.buyList.create({
        data: { ...draft, slug: publicSlug(draft.name, 'list'), ownerUserId: actorUserId, status: 'draft', currentVersion: 0, revision: 0 }
      })
      return present(saved, null)
    },

    async update(actorUserId, id, input) {
      const current = await owned(db, actorUserId, id)
      if (current.status === 'archived') throw new CommunityConflictError('An archived Buy List cannot be edited')
      const expected = input?.expectedRevision
      if (!Number.isInteger(expected) || expected !== current.revision) {
        throw new CommunityConflictError('This Buy List was updated somewhere else', { code: 'REVISION_CONFLICT' })
      }
      const draft = validateBuyList({ ...input, publisherKind: current.publisherKind, profileId: current.profileId })
      const changed = await db.buyList.updateMany({
        where: { id, ownerUserId: actorUserId, revision: expected, status: { not: 'archived' } },
        data: { ...draft, revision: { increment: 1 } }
      })
      if (changed.count !== 1) throw new CommunityConflictError('This Buy List was updated somewhere else', { code: 'REVISION_CONFLICT' })
      const saved = await db.buyList.findUnique({ where: { id } })
      const version = saved.publishedVersionId
        ? await db.buyListVersion.findUnique({ where: { id: saved.publishedVersionId } })
        : null
      return present(saved, version)
    },

    async publish(actorUserId, id, { expectedRevision } = {}) {
      const current = await owned(db, actorUserId, id)
      if (current.status === 'archived') throw new CommunityConflictError('An archived Buy List cannot be published')
      if (!Number.isInteger(expectedRevision) || expectedRevision !== current.revision) {
        throw new CommunityConflictError('This Buy List was updated somewhere else', { code: 'REVISION_CONFLICT' })
      }
      const draft = asDraft(current)
      const contentHash = buyListContentHash(draft)
      const version = current.currentVersion + 1
      const versionId = buyListVersionId(id, version, contentHash)
      const existing = await db.buyListVersion.findUnique({ where: { id: versionId } })
      if (existing) throw new CommunityConflictError('This version was already published')
      const published = await db.buyListVersion.create({
        data: {
          id: versionId,
          buyListId: id,
          version,
          contentHash,
          name: draft.name,
          description: draft.description,
          listKind: draft.listKind,
          lines: draft.lines,
          totalValueMicros: draft.totalValueMicros,
          sourceKind: draft.sourceKind,
          snapshotAt: draft.snapshotAt,
          createdBy: actorUserId
        }
      })
      const changed = await db.buyList.updateMany({
        where: { id, ownerUserId: actorUserId, revision: expectedRevision, status: { not: 'archived' } },
        data: {
          status: 'published',
          currentVersion: version,
          publishedVersionId: published.id,
          publishedAt: current.publishedAt ?? new Date(),
          revision: { increment: 1 }
        }
      })
      if (changed.count !== 1) throw new CommunityConflictError('This Buy List was updated somewhere else', { code: 'REVISION_CONFLICT' })
      const saved = await db.buyList.findUnique({ where: { id } })
      return present(saved, published)
    },

    async listOwned(actorUserId) {
      const rows = await db.buyList.findMany({
        where: { ownerUserId: actorUserId, status: { not: 'archived' } },
        orderBy: { updatedAt: 'desc' }
      })
      return rows.map(row => present(row, null))
    },

    async listPublished() {
      const rows = await db.buyList.findMany({
        where: { status: 'published' },
        orderBy: { publishedAt: 'desc' },
        take: 50
      })
      const versions = rows.length
        ? await db.buyListVersion.findMany({ where: { id: { in: rows.map(row => row.publishedVersionId).filter(Boolean) } } })
        : []
      const byId = new Map(versions.map(version => [version.id, version]))
      return rows.map(row => present(row, byId.get(row.publishedVersionId) ?? null))
    },

    async getOwned(actorUserId, id) {
      const row = await owned(db, actorUserId, id)
      const version = row.publishedVersionId
        ? await db.buyListVersion.findUnique({ where: { id: row.publishedVersionId } })
        : null
      return present(row, version)
    },

    async archive(actorUserId, id, { expectedRevision } = {}) {
      const current = await owned(db, actorUserId, id)
      if (!Number.isInteger(expectedRevision) || expectedRevision !== current.revision) {
        throw new CommunityConflictError('This Buy List was updated somewhere else', { code: 'REVISION_CONFLICT' })
      }
      const changed = await db.buyList.updateMany({
        where: { id, revision: expectedRevision },
        data: { status: 'archived', archivedAt: new Date(), revision: { increment: 1 } }
      })
      if (changed.count !== 1) throw new CommunityConflictError('This Buy List was updated somewhere else', { code: 'REVISION_CONFLICT' })
      const saved = await db.buyList.findUnique({ where: { id } })
      const version = saved.publishedVersionId
        ? await db.buyListVersion.findUnique({ where: { id: saved.publishedVersionId } })
        : null
      return present(saved, version)
    }
  }
}

export function assertBuyListVersionUntouched(before, after) {
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    throw new CommunityValidationError('A published Buy List version cannot change')
  }
}
