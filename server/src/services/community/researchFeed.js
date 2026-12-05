/** Published investigations from followed profiles and platform personalities. */
import prisma from '../../loaders/prisma.js'
import { projectPublishedResearch } from './profileDomain.js'

function publicationCard(pub, profile) {
  const payload = pub.publicPayload && typeof pub.publicPayload === 'object' ? pub.publicPayload : {}
  const projected = projectPublishedResearch(payload)
  return {
    id: pub.id,
    sessionDate: pub.sessionDate,
    headline: pub.headline,
    summary: pub.summary,
    publishedAt: pub.publishedAt,
    conclusions: Array.isArray(payload.conclusions) ? payload.conclusions : projected.conclusions,
    hypothesisRevisions: Array.isArray(payload.hypothesisRevisions) ? payload.hypothesisRevisions : [],
    outcomes: Array.isArray(payload.outcomes) ? payload.outcomes : [],
    // Research-ledger findings carry their basis, limits and cited evidence (with evidence class).
    ...(payload.sourceKind === 'research_ledger_finding' ? {
      kind: 'finding',
      symbol: payload.symbol ?? null,
      basis: payload.basis ?? null,
      limitations: Array.isArray(payload.limitations) ? payload.limitations : [],
      evidence: Array.isArray(payload.evidence) ? payload.evidence.map(e => ({
        title: e.title, relation: e.relation, evidenceClass: e.evidenceClass, sourceKind: e.sourceKind, url: e.url ?? null
      })) : [],
      relatesTo: payload.relatesTo ?? null,
      corrections: Array.isArray(payload.corrections) ? payload.corrections : []
    } : {}),
    profile: {
      handle: profile.handle,
      displayName: profile.displayName,
      profileKind: profile.profileKind
    }
  }
}

export async function listCommunityResearchFeed(userId = null, { prismaClient = prisma, limit = 30 } = {}) {
  const follows = userId
    ? await prismaClient.profileFollow.findMany({
      where: { followerUserId: userId },
      select: { profileId: true },
      take: 50
    })
    : []
  const followedIds = follows.map(row => row.profileId)
  const profiles = await prismaClient.publicProfile.findMany({
    where: {
      visibility: 'public',
      status: 'active',
      OR: [
        { profileKind: 'platform_personality' },
        ...(followedIds.length ? [{ id: { in: followedIds } }] : [])
      ]
    },
    select: { id: true, handle: true, displayName: true, profileKind: true }
  })
  if (!profiles.length) return { items: [] }
  const take = Math.min(40, Math.max(1, Number(limit) || 30))
  const publications = await prismaClient.publicResearchPublication.findMany({
    where: { profileId: { in: profiles.map(profile => profile.id) } },
    orderBy: [{ publishedAt: 'desc' }, { sessionDate: 'desc' }],
    take
  })
  const byId = new Map(profiles.map(profile => [profile.id, profile]))
  return {
    items: publications.flatMap(pub => {
      const profile = byId.get(pub.profileId)
      return profile ? [publicationCard(pub, profile)] : []
    })
  }
}
